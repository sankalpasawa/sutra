const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "27 Nov 2026, 05:20" of a recorded time; '' when it is not one. */
export function when(iso: string): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(iso)
  return m && MONTHS[+m[2] - 1] ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}, ${m[4]}:${m[5]}` : ''
}

export const WORDS = {
  soon: 'Your result will appear here when the team finishes.',
  noFiles: 'This run produced no files.',
  cantShow: "This file can't be shown here (it may be over 2 MB).",
  noRecord: 'This result is in your folder; its record could not be read here.',
  notCopied: 'This file is larger than 5 MB, so it is not shown here. It is in your folder.',
  notText: 'This kind of file has no preview here. Open it, or show it in its folder.',
  noPreview: 'No preview for this kind of file. Use Download.',
  opening: 'Opening…',
  cutBySize: 'Pages are cut by size, so a line can run on to the next page.',
  partFailed: 'This part of the result could not be read.',
  readingTable: 'Reading the rest of the table…',
} as const
