import { realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { z } from 'zod';

export const itemId = z.string().regex(/^[a-z0-9-]{1,64}$/);
const absolute = z.string().min(1).max(2048).refine(value => isAbsolute(value) && !value.includes('\0'));
const entry = z.object({
  id: itemId,
  title: z.string().trim().min(1).max(120),
  durationMs: z.number().int().min(1).max(604_800_000),
  root: itemId,
  file: z.string().min(1).max(1024).refine(value =>
    !isAbsolute(value) && !value.includes('://') && !value.includes('\0')
    && value.split('/').every(part => part !== '..' && part !== '.' && part !== '')),
}).strict();

export const libraryConfig = z.object({
  executable: absolute,
  roots: z.record(itemId, absolute).refine(value => Object.keys(value).length <= 16),
  items: z.array(entry).max(250),
}).strict().superRefine((library, context) => {
  const ids = new Set<string>();
  library.items.forEach((item, index) => {
    if (ids.has(item.id) || !Object.hasOwn(library.roots, item.root)) {
      context.addIssue({ code: 'custom', path: ['items', index], message: 'Duplicate ID or unknown root' });
    }
    ids.add(item.id);
  });
});

export type LibraryConfig = z.output<typeof libraryConfig>;

export async function openApprovedLibrary(input: unknown) {
  const config = libraryConfig.parse(input);
  const roots = new Map(await Promise.all(Object.entries(config.roots).map(async ([id, directory]) => {
    const canonical = await realpath(directory);
    if (!(await stat(canonical)).isDirectory()) throw new Error('Approved root must be a directory');
    return [id, canonical] as const;
  })));
  const entries = new Map(config.items.map(item => [item.id, item]));

  return {
    executable: config.executable,
    items: config.items.map(({ id, title, durationMs }) => ({ id, title, durationMs })),
    async resolveMediaPath(id: string) {
      const item = entries.get(id);
      const root = item && roots.get(item.root);
      if (!item || !root) throw new Error('Media is not approved');
      // Refuse replaced roots and symlink escapes. Callers control root writes.
      if (await realpath(root) !== root) throw new Error('Approved root changed');
      const file = await realpath(resolve(root, item.file));
      const rel = relative(root, file);
      if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)
        || !['.mp4', '.mkv'].includes(extname(file).toLowerCase()) || !(await stat(file)).isFile()) {
        throw new Error('File is not approved local video');
      }
      return file;
    },
  };
}
