import { XMLParser } from 'fast-xml-parser';
import JSZip from 'jszip';
import { compose, parseTransform, type Mesh, type Transform, type Vec3 } from './geometry';

/** One printable solid on a plate, with its full transform (component, then build item). */
export interface PlatePart {
  mesh: Mesh;
  meshKey: string;
  transform: Transform;
}

export interface Plate {
  id: number;
  name: string;
  parts: PlatePart[];
}

type Xml = Record<string, unknown>;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseAttributeValue: false,
  parseTagValue: false,
  processEntities: { enabled: true, maxTotalExpansions: 100_000, maxExpandedLength: 10_000_000 },
});

function children(node: unknown, ...path: string[]): Xml[] {
  let nodes: unknown[] = [node];
  for (const key of path) {
    nodes = nodes.flatMap((n) => {
      const value = (n as Xml | undefined)?.[key];
      return value === undefined ? [] : Array.isArray(value) ? value : [value];
    });
  }
  return nodes as Xml[];
}

function attr(node: Xml, name: string): string {
  const value = node[`@${name}`];
  if (typeof value !== 'string') throw new Error(`Missing attribute "${name}"`);
  return value;
}

const optionalAttr = (node: Xml, name: string) => node[`@${name}`] as string | undefined;

function metadata(node: Xml, key: string): string | undefined {
  const entry = children(node, 'metadata').find((m) => m['@key'] === key);
  return entry && attr(entry, 'value');
}

function parseMesh(node: Xml): Mesh {
  return {
    vertices: children(node, 'vertices', 'vertex').map((v): Vec3 => [
      Number(attr(v, 'x')),
      Number(attr(v, 'y')),
      Number(attr(v, 'z')),
    ]),
    triangles: children(node, 'triangles', 'triangle').map((t): Vec3 => [
      Number(attr(t, 'v1')),
      Number(attr(t, 'v2')),
      Number(attr(t, 'v3')),
    ]),
  };
}

/** Reads a Bambu Studio project. Works in both Node and the browser. */
export async function readProject(data: ArrayBuffer | Uint8Array): Promise<Plate[]> {
  const zip = await JSZip.loadAsync(data);
  const readXml = async (path: string): Promise<Xml> => {
    const file = zip.file(path.replace(/^\//, ''));
    if (!file) throw new Error(`Missing ${path} in 3MF`);
    return parser.parse(await file.async('string')) as Xml;
  };

  const model = await readXml('3D/3dmodel.model');
  const settings = await readXml('Metadata/model_settings.config');
  const objects = new Map(
    children(model, 'model', 'resources', 'object').map((o) => [attr(o, 'id'), o]),
  );
  const items = children(model, 'model', 'build', 'item');

  const meshCache = new Map<string, Mesh>();
  const loadMesh = async (path: string, objectId: string): Promise<Mesh> => {
    const key = `${path}#${objectId}`;
    if (!meshCache.has(key)) {
      const doc = await readXml(path);
      for (const object of children(doc, 'model', 'resources', 'object')) {
        const mesh = children(object, 'mesh')[0];
        if (mesh) meshCache.set(`${path}#${attr(object, 'id')}`, parseMesh(mesh));
      }
    }
    const mesh = meshCache.get(key);
    if (!mesh) throw new Error(`No mesh for ${key}`);
    return mesh;
  };

  const plates: Plate[] = [];
  for (const plate of children(settings, 'config', 'plate')) {
    const parts: PlatePart[] = [];
    for (const instance of children(plate, 'model_instance')) {
      const objectId = metadata(instance, 'object_id');
      const instanceId = Number(metadata(instance, 'instance_id') ?? 0);
      const object = objects.get(objectId ?? '');
      const item = items.filter((i) => attr(i, 'objectid') === objectId)[instanceId];
      if (!object || !item) throw new Error(`Unresolved object ${objectId} on a plate`);
      const itemTransform = parseTransform(optionalAttr(item, 'transform'));
      for (const component of children(object, 'components', 'component')) {
        const path = attr(component, 'path');
        const id = attr(component, 'objectid');
        parts.push({
          mesh: await loadMesh(path, id),
          meshKey: `${path}#${id}`,
          transform: compose(parseTransform(optionalAttr(component, 'transform')), itemTransform),
        });
      }
    }
    plates.push({
      id: Number(metadata(plate, 'plater_id')),
      name: metadata(plate, 'plater_name') ?? '',
      parts,
    });
  }
  return plates;
}
