/** Filesystem-safe slug used for project folders and export file names. */
export function slugify(name: string, maxLength = 40): string {
  const base = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const cut = base.slice(0, maxLength).replace(/-+$/g, '')
  return cut || 'untitled-cut'
}

/** "My Trip" + "mp4" → "my-trip.mp4". */
export function outputName(projectName: string, ext: string): string {
  return `${slugify(projectName)}.${ext.replace(/^\./, '')}`
}
