export const fileTypes: Record<string, string> = {
  pdf: 'application/pdf',
  mid: 'audio/midi',
  midi: 'audio/midi',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  dxf: 'application/dxf',
  dwg: 'application/acad',
  stl: 'model/stl',
  step: 'model/step',
  stp: 'model/step',
  musicxml: 'application/octet-stream',
};
export const chunkSize = 1024 * 1024;
export const maxSize = 128 * chunkSize;
export type CourseFile = {
  id: string;
  name: string;
  mime: string;
  size: number;
  scope: string;
  token?: string;
  local?: string;
};
export type CourseExtras = { notes?: string; localFiles?: CourseFile[] };
export function mediaType(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  return name.includes('.') && Object.hasOwn(fileTypes, ext) ? fileTypes[ext] : '';
}
