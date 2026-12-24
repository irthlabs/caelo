// Offline export converter, not a live audit. The caller supplies matching,
// current exports for the intended repository, organization and branch.
// Organization 2FA does not demonstrate phishing-resistant authentication.
// Branch settings can have bypasses; Actions defaults can be overridden by YAML.
// Field references:
// https://docs.github.com/en/rest/orgs/orgs#get-an-organization
// https://docs.github.com/en/rest/branches/branch-protection#get-branch-protection
// https://docs.github.com/en/rest/repos/repos#get-a-repository
// https://docs.github.com/en/rest/actions/permissions#get-default-workflow-permissions-for-a-repository
export const MAX_BYTES = 1024 * 1024;
const keys = ['twoFactor', 'protectedBranch', 'dependabotSecurityUpdates', 'branchReviews', 'codeOwners', 'statusChecks',
  'signedCommits', 'secretScanning', 'pushProtection', 'readOnlyActions'];
const unknown = () => Object.fromEntries(keys.map(key => [key, 'unknown']));
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const field = (value, key) => record(value) && Object.hasOwn(value, key) ? value[key] : undefined;
const boolean = value => value === true ? 'pass' : value === false ? 'fail' : 'unknown';
const status = value => value === 'enabled' ? 'pass' : value === 'disabled' ? 'fail' : 'unknown';

function checksStatus(value) {
  if (!record(value)) return 'unknown';
  const contexts = field(value, 'contexts');
  const checks = field(value, 'checks');
  const text = value => typeof value === 'string' && value.trim().length > 0;
  if (contexts !== undefined && (!Array.isArray(contexts) || !contexts.every(text))) return 'unknown';
  if (checks !== undefined && (!Array.isArray(checks) || !checks.every(check => text(field(check, 'context'))))) return 'unknown';
  if (contexts?.length || checks?.length) return 'pass';
  return Array.isArray(contexts) || Array.isArray(checks) ? 'fail' : 'unknown';
}

// GitHub responses carry the repository and branch they describe. Settings from two
// repositories never describe one release, so a conflict leaves every status unknown.
function conflicting(source) {
  const repositories = new Set();
  const branches = new Set();
  const lower = value => value.toLowerCase();
  const urls = [
    field(field(source, 'repository'), 'url'),
    field(field(source, 'branch'), 'protection_url'),
    field(field(field(source, 'branch'), '_links'), 'self'),
    field(field(field(source, 'branch'), 'commit'), 'url'),
    field(field(source, 'protection'), 'url'),
  ];
  const fullName = field(field(source, 'repository'), 'full_name');
  if (typeof fullName === 'string') repositories.add(lower(fullName));
  for (const url of urls) {
    const match = typeof url === 'string' && /\/repos\/([^/?#]+\/[^/?#]+)(?:\/branches\/([^?#]+?)(?:\/protection)?$)?/.exec(url);
    if (!match) continue;
    repositories.add(lower(match[1]));
    if (match[2]) try { branches.add(decodeURIComponent(match[2])); } catch { return true; }
  }
  const name = field(field(source, 'branch'), 'name');
  if (typeof name === 'string') branches.add(name);
  const owner = field(field(source, 'organization'), 'login');
  return repositories.size > 1 || branches.size > 1 ||
    typeof owner === 'string' && [...repositories].some(repository => !repository.startsWith(lower(owner) + '/'));
}

export function convertGithub(source) {
  const result = unknown();
  if (!record(source) || conflicting(source)) return result;
  const protection = field(source, 'protection');
  const reviews = field(protection, 'required_pull_request_reviews');
  const count = field(reviews, 'required_approving_review_count');
  const security = field(field(source, 'repository'), 'security_and_analysis');
  const permissions = field(field(source, 'actions'), 'default_workflow_permissions');
  result.twoFactor = boolean(field(field(source, 'organization'), 'two_factor_requirement_enabled'));
  result.protectedBranch = boolean(field(field(source, 'branch'), 'protected'));
  result.dependabotSecurityUpdates = status(field(field(security, 'dependabot_security_updates'), 'status'));
  result.branchReviews = Number.isInteger(count) && count >= 0 && count <= 6 ? (count > 0 ? 'pass' : 'fail') : 'unknown';
  result.codeOwners = boolean(field(reviews, 'require_code_owner_reviews'));
  result.statusChecks = checksStatus(field(protection, 'required_status_checks'));
  result.signedCommits = boolean(field(field(protection, 'required_signatures'), 'enabled'));
  result.secretScanning = status(field(field(security, 'secret_scanning'), 'status'));
  result.pushProtection = status(field(field(security, 'secret_scanning_push_protection'), 'status'));
  result.readOnlyActions = permissions === 'read' ? 'pass' : permissions === 'write' ? 'fail' : 'unknown';
  return result;
}
