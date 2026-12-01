import JSZip from 'jszip';
import type { Mesh } from './geometry';

export interface WriteCopy {
  x: number;
  y: number;
  /** Zero-based plate, for Bambu Studio. */
  bed: number;
}

export interface WriteObject {
  name: string;
  mesh: Mesh;
  /** Where each copy goes; the mesh itself isn't turned. */
  copies: WriteCopy[];
  /** Slicer settings for this object. Only a Bambu Studio project can hold them. */
  overrides: Record<string, string>;
}

export interface WriteOptions {
  title: string;
  objects: WriteObject[];
}

export const CORE_NS = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02';

export const escapeXml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!,
  );

export const num = (n: number) => String(Number(n.toFixed(5)));

export function meshXml(mesh: Mesh): string {
  const vertices = mesh.vertices.map(
    ([x, y, z]) => `<vertex x="${num(x)}" y="${num(y)}" z="${num(z)}"/>`,
  );
  const triangles = mesh.triangles.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`);
  return `<mesh><vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles></mesh>`;
}

/** Credits the model's author in every file. */
export const creditXml = (title: string) =>
  [
    `<metadata name="Title">${escapeXml(title)}</metadata>`,
    '<metadata name="Designer">AdamKozakGrafika</metadata>',
    '<metadata name="Description">Parts from the modular pegboard 3.0 by AdamKozakGrafika</metadata>',
  ].join('\n');

export const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>';

export const relsXml = (targets: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${targets
    .map(
      (target, i) =>
        `<Relationship Target="${target}" Id="rel-${i + 1}" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>`,
    )
    .join('')}</Relationships>`;

export async function toBytes(zip: JSZip): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' }));
}

/** Writes a plain 3MF (core specification), readable by any slicer. */
export async function write3mf({ title, objects }: WriteOptions): Promise<Uint8Array<ArrayBuffer>> {
  const resources = objects.map(
    (o, i) =>
      `<object id="${i + 1}" type="model" name="${escapeXml(o.name)}">${meshXml(o.mesh)}</object>`,
  );
  const items = objects.flatMap((object, i) =>
    object.copies.map(
      ({ x, y }) =>
        `<item objectid="${i + 1}" transform="1 0 0 0 1 0 0 0 1 ${num(x)} ${num(y)} 0"/>`,
    ),
  );
  const zip = new JSZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES);
  zip.file('_rels/.rels', relsXml(['/3D/3dmodel.model']));
  zip.file(
    '3D/3dmodel.model',
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<model unit="millimeter" xml:lang="en-US" xmlns="${CORE_NS}">`,
      creditXml(title),
      '<metadata name="LicenseTerms">Standard Digital File License</metadata>',
      '<metadata name="Application">modular-pegboard-designer</metadata>',
      `<resources>${resources.join('\n')}</resources>`,
      `<build>${items.join('\n')}</build>`,
      '</model>',
    ].join('\n'),
  );
  return toBytes(zip);
}
