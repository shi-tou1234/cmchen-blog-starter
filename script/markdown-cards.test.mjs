import assert from 'node:assert/strict';
import test from 'node:test';
import { GithubCardComponent } from '../src/plugins/rehype-component-github-card.mjs';
import { MusicCardComponent } from '../src/plugins/rehype-component-music-card.mjs';

for (const [name, render, props, key, value, href] of [
  ['GitHub', GithubCardComponent, { repo: 'withastro/astro' }, 'dataRepo', 'withastro/astro', 'https://github.com/withastro/astro'],
  ['网易云', MusicCardComponent, { id: '123' }, 'dataSongId', '123', 'https://music.163.com/song?id=123'],
]) {
  test(`${name} 卡片保留静态链接和数据，同一张卡片不依赖随机 ID 或内联脚本`, () => {
    const card = render(props, []);
    assert.equal(card.tagName, 'a');
    assert.equal(card.properties.href, href);
    assert.equal(card.properties[key], value);
    assert.deepEqual(card, render(props, []));
    assert.doesNotMatch(JSON.stringify(card), /"tagName":"script"|"id":/);
  });

  test(`${name} 卡片忽略无效参数和非叶节点`, () => {
    assert.equal(render({ repo: 'invalid', id: 'bad' }, []).tagName, 'div');
    assert.equal(render(props, [{ type: 'text', value: 'x' }]).tagName, 'div');
  });
}
