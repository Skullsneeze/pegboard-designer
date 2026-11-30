import JSZip from 'jszip';
import type { Mesh } from './geometry';

export interface WriteObject {
  name: string;
  mesh: Mesh;
  /** Where each copy goes; the mesh itself isn't turned. */
  copies: { x: number; y: number }[];
}

export interface WriteOptions {
  title: string;
  objects: WriteObject[];
}

const CORE_NS = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02';

const escapeXml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!,
  );

const num = (n: number) => String(Number(n.toFixed(5)));

function objectXml(object: WriteObject, id: number): string {
  const vertices = object.mesh.vertices.map(
    ([x, y, z]) => `<vertex x="${num(x)}" y="${num(y)}" z="${num(z)}"/>`,
  );
  const triangles = object.mesh.triangles.map(
    ([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`,
  );
  return `<object id="${id}" type="model" name="${escapeXml(object.name)}"><mesh><vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles></mesh></object>`;
}

/** Writes a plain 3MF (core specification), readable by any slicer. */
export async function write3mf({ title, objects }: WriteOptions): Promise<Uint8Array<ArrayBuffer>> {
  const items = objects.flatMap((object, i) =>
    object.copies.map(
      ({ x, y }) =>
        `<item objectid="${i + 1}" transform="1 0 0 0 1 0 0 0 1 ${num(x)} ${num(y)} 0"/>`,
    ),
  );
  const model = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<model unit="millimeter" xml:lang="en-US" xmlns="${CORE_NS}">`,
    `<metadata name="Title">${escapeXml(title)}</metadata>`,
    '<metadata name="Designer">AdamKozakGrafika</metadata>',
    '<metadata name="Description">Parts from IKEA Skadis modular pegboard 3.0</metadata>',
    '<metadata name="LicenseTerms">Standard Digital File License</metadata>',
    '<metadata name="Application">skadis-designer</metadata>',
    `<resources>${objects.map((o, i) => objectXml(o, i + 1)).join('\n')}</resources>`,
    `<build>${items.join('\n')}</build>`,
    '</model>',
  ].join('\n');

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
  );
  zip.file('3D/3dmodel.model', model);
  return new Uint8Array(await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' }));
}
