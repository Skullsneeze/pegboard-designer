import { expect, it } from 'vitest';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import App from './App.vue';

it('renders the board, the controls and the parts list', async () => {
  const html = await renderToString(createSSRApp(App));
  expect(html).toContain('1000 mm');
  expect(html.match(/class="part /g)).toHaveLength(30);
  expect(html).toContain('connectors x25');
  expect(html).toContain('Shuffle layout');
});
