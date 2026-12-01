import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { catalogue } from '../../catalogue';
import type { Project } from '../../threemf/parse';

/** The original 3MF files the user has added. They are only ever read in the browser. */
export function useSources() {
  const projects = shallowRef<ReadonlyMap<string, Project>>(new Map());
  const reading = ref(false);
  const problem = ref('');
  const dragging = ref(false);

  async function add(list: FileList | null | undefined) {
    const added = [...(list ?? [])];
    if (!added.length) return;
    problem.value = '';
    reading.value = true;
    const problems: string[] = [];
    try {
      const [{ readProject }, { matchSource }] = await Promise.all([
        import('../../threemf/parse'),
        import('../../threemf/source'),
      ]);
      for (const file of added) {
        try {
          const project = await readProject(await file.arrayBuffer());
          const source = matchSource(project, catalogue);
          if (source) projects.value = new Map(projects.value).set(source, project);
          else problems.push(`${file.name} isn't one of the three original files.`);
        } catch {
          problems.push(`${file.name} can't be read as a Bambu Studio 3MF.`);
        }
      }
    } catch {
      problems.push("Couldn't load the 3MF reader. Reload the page and try again.");
    }
    reading.value = false;
    problem.value = problems.join(' ');
  }

  // Files can be dropped anywhere on the page.
  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
  function onDragOver(event: DragEvent) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragging.value = true;
  }
  function onDragLeave(event: DragEvent) {
    if (!event.relatedTarget) dragging.value = false;
  }
  function onDrop(event: DragEvent) {
    dragging.value = false;
    if (!hasFiles(event)) return;
    event.preventDefault();
    void add(event.dataTransfer?.files);
  }
  onMounted(() => {
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('dragover', onDragOver);
    window.removeEventListener('dragleave', onDragLeave);
    window.removeEventListener('drop', onDrop);
  });

  return { projects, reading, problem, dragging, add };
}

export type Sources = ReturnType<typeof useSources>;
