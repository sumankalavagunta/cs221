import { lstat, readFile, readdir, realpath, rm } from 'node:fs/promises';
import path from 'node:path';

const INDEX_DIRECTORY = /^[a-f0-9]{20}$/;
const unsafe = () => new Error('Published index cleanup encountered an unsafe filesystem path.');

async function directoryAt(expected) {
  const stat = await lstat(expected);
  if (stat.isSymbolicLink() || !stat.isDirectory() || await realpath(expected) !== expected) throw unsafe();
}

function within(root, target) {
  const relative = path.relative(root, target);
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative);
}

/** Check every descendant before recursive removal, including Windows junctions. */
async function checkTree(directory, root) {
  if (!within(root, directory)) throw unsafe();
  await directoryAt(directory);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.resolve(directory, entry.name);
    if (!within(root, target)) throw unsafe();
    const stat = await lstat(target);
    if (stat.isSymbolicLink() || await realpath(target) !== target) throw unsafe();
    if (stat.isDirectory()) await checkTree(target, root);
    else if (!stat.isFile()) throw unsafe();
  }
}

function containsSource(item, ids) {
  if (ids.has(item?.metadata?.sourceId) || ids.has(item?.id)) return true;
  if (typeof item?.id !== 'string') return false;
  // Old indexes predate sourceId metadata. Match only generated/imported chunk IDs,
  // not arbitrary common prefixes (e.g. source-1 must not delete source-10).
  for (const id of ids) {
    if (item.id.startsWith(id) && /^-[pg][0-9]+$/.test(item.id.slice(id.length))) return true;
  }
  return false;
}

/**
 * Remove historical published vector caches containing a deleted source.
 * Call only after committing a replacement active index without these sources.
 * The fixed evaluation seed index and unrelated files are outside this scope.
 */
export async function purgePublishedSources(dataPath, sourceIds) {
  if (!Array.isArray(sourceIds) || sourceIds.some(id => typeof id !== 'string' || !id || id.length > 128)) {
    throw new TypeError('Published index cleanup requires source IDs.');
  }
  const ids = new Set(sourceIds);
  if (!ids.size) return { removedIndexes: 0 };
  const suppliedRoot = path.resolve(dataPath);
  let root;
  try {
    const stat = await lstat(suppliedRoot);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw unsafe();
    const dataRoot = await realpath(suppliedRoot);
    root = path.join(dataRoot, 'published');
    await directoryAt(root);
  } catch (error) {
    if (error.code === 'ENOENT') return { removedIndexes: 0 };
    throw error;
  }
  let removedIndexes = 0;
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!INDEX_DIRECTORY.test(entry.name)) continue;
    const directory = path.resolve(root, entry.name);
    if (path.dirname(directory) !== root) throw unsafe();
    try {
      await directoryAt(directory);
      const filename = path.join(directory, 'index.json');
      const stat = await lstat(filename);
      if (stat.isSymbolicLink() || !stat.isFile() || await realpath(filename) !== filename) throw unsafe();
      const index = JSON.parse(await readFile(filename, 'utf8'));
      if (!index || !Array.isArray(index.items)) throw new Error('Published index cleanup found an unreadable index.');
      if (!index.items.some(item => containsSource(item, ids))) continue;
      // Recheck the pinned root and complete target immediately before deletion.
      await directoryAt(root);
      await checkTree(directory, root);
      await rm(directory, { recursive: true, force: true });
      removedIndexes++;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return { removedIndexes };
}
