/** Examples of a path, written the way this computer writes one. The app answers this computer only (127.0.0.1), so the browser's system is the system of the files. */
export const isWindows = (platform: string = typeof navigator === 'undefined' ? '' : navigator.platform): boolean => /Win/i.test(platform)

export const exampleFolder = (name: string, windows = isWindows()): string => (windows ? `D:\\Work\\${name}` : `~/Documents/${name}`)

export const exampleProgram = (name: string, windows = isWindows()): string => (windows ? `C:\\Users\\you\\.local\\bin\\${name}.exe` : `~/.local/bin/${name}`)
