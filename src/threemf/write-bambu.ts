import JSZip from 'jszip';
import {
  CONTENT_TYPES,
  CORE_NS,
  creditXml,
  escapeXml,
  meshXml,
  num,
  relsXml,
  toBytes,
  type WriteOptions,
} from './write';

export interface BambuOptions extends WriteOptions {
  /** Written as-is: Bambu Studio only reads plates and settings from files it recognises. */
  application: string;
  /** The print profile from the original file. */
  settings: Record<string, unknown>;
  plateNames: string[];
}

const PRODUCTION_NS = 'http://schemas.microsoft.com/3dmanufacturing/production/2015/06';
const BAMBU_NS = 'http://schemas.bambulab.com/package/2021';
const MODEL_ATTRIBUTES = `unit="millimeter" xml:lang="en-US" xmlns="${CORE_NS}" xmlns:p="${PRODUCTION_NS}" xmlns:BambuStudio="${BAMBU_NS}" requiredextensions="p"`;

const uuid = (kind: number, n: number) =>
  `${n.toString(16).padStart(8, '0')}-0000-4000-8000-${kind.toString(16).padStart(12, '0')}`;

const meta = (key: string, value: string | number) =>
  `<metadata key="${escapeXml(key)}" value="${escapeXml(String(value))}"/>`;

/** Writes a Bambu Studio project: named plates, the print profile and per-object settings. */
export async function writeBambu(options: BambuOptions): Promise<Uint8Array<ArrayBuffer>> {
  const { objects, plateNames } = options;
  const entries = objects.map((object, i) => ({
    ...object,
    path: `/3D/Objects/object_${i + 1}.model`,
    meshId: 2 * i + 1,
    id: 2 * i + 2,
  }));

  const zip = new JSZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES);
  zip.file('_rels/.rels', relsXml(['/3D/3dmodel.model']));
  zip.file('3D/_rels/3dmodel.model.rels', relsXml(entries.map((e) => e.path)));

  for (const e of entries) {
    zip.file(
      e.path.slice(1),
      `<?xml version="1.0" encoding="UTF-8"?>\n<model ${MODEL_ATTRIBUTES}>\n<metadata name="BambuStudio:3mfVersion">1</metadata>\n<resources><object id="${e.meshId}" p:UUID="${uuid(1, e.meshId)}" type="model">${meshXml(e.mesh)}</object></resources>\n<build/>\n</model>`,
    );
  }

  const resources = entries.map(
    (e) =>
      `<object id="${e.id}" p:UUID="${uuid(2, e.id)}" type="model"><components><component p:path="${e.path}" objectid="${e.meshId}" p:UUID="${uuid(3, e.id)}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/></components></object>`,
  );
  let item = 0;
  const items = entries.flatMap((e) =>
    e.copies.map(
      ({ x, y }) =>
        `<item objectid="${e.id}" p:UUID="${uuid(4, ++item)}" transform="1 0 0 0 1 0 0 0 1 ${num(x)} ${num(y)} 0" printable="1"/>`,
    ),
  );
  zip.file(
    '3D/3dmodel.model',
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<model ${MODEL_ATTRIBUTES}>`,
      `<metadata name="Application">${escapeXml(options.application)}</metadata>`,
      '<metadata name="BambuStudio:3mfVersion">1</metadata>',
      creditXml(options.title),
      '<metadata name="License">Standard Digital File License</metadata>',
      `<resources>${resources.join('\n')}</resources>`,
      `<build p:UUID="${uuid(5, 1)}">${items.join('\n')}</build>`,
      '</model>',
    ].join('\n'),
  );

  const objectSettings = entries.map(
    (e) =>
      `<object id="${e.id}">${meta('name', e.name)}${meta('extruder', 1)}${Object.entries(
        e.overrides,
      )
        .map(([key, value]) => meta(key, value))
        .join(
          '',
        )}<part id="${e.meshId}" subtype="normal_part">${meta('name', e.name)}${meta('matrix', '1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1')}</part></object>`,
  );
  let identify = 0;
  const plates = plateNames.map((name, bed) => {
    const instances = entries.flatMap((e) =>
      e.copies.flatMap((copy, instance) =>
        copy.bed === bed
          ? [
              `<model_instance>${meta('object_id', e.id)}${meta('instance_id', instance)}${meta('identify_id', 100 + ++identify)}</model_instance>`,
            ]
          : [],
      ),
    );
    return `<plate>${meta('plater_id', bed + 1)}${meta('plater_name', name)}${meta('locked', 'false')}${meta('filament_map_mode', 'Auto For Flush')}${instances.join('')}</plate>`;
  });
  zip.file(
    'Metadata/model_settings.config',
    `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${[...objectSettings, ...plates].join('\n')}\n</config>`,
  );

  // These hold one value per plate.
  const settings = { ...options.settings };
  for (const key of ['wipe_tower_x', 'wipe_tower_y']) {
    const value = settings[key];
    if (Array.isArray(value) && value.length)
      settings[key] = Array.from({ length: plateNames.length }, () => value[0] as unknown);
  }
  zip.file('Metadata/project_settings.config', JSON.stringify(settings, null, 4));
  return toBytes(zip);
}
