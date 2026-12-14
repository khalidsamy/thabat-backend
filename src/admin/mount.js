/**
 * Where the door goes, decided from the environment and nothing else.
 *
 * Both a path and a secret have to be present. One missing and there is no admin
 * surface at all, which is the state a project should sit in until its owner has
 * decided otherwise: nothing to find, nothing to probe, no route that answers
 * differently from any other.
 */
const adminMountPath = (env = process.env) => {
  const path = String(env.ADMIN_PATH || '').trim();
  const secret = String(env.ADMIN_SECRET || '').trim();

  if (!secret || secret.length < 32) return null;
  if (!path.startsWith('/') || path.length < 2) return null;
  if (path.includes('//') || /\s/.test(path)) return null;

  return path.replace(/\/+$/, '');
};

module.exports = { adminMountPath };
