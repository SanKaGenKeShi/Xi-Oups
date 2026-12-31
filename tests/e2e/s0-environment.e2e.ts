// wdio.conf.ts 的 specs 匹配 ./tests/e2e/**/*.e2e.ts，Mocha 提供 describe/it/expect 全局对象。
// 选择器按 AppShell 实际挂载的 DOM 定位，避免文本查询命中包含该文本的祖先元素。
describe('XiOpus 真机工作台冒烟验收', () => {
  it('启动后显示 XiOpus 标题栏与编辑工作台', async () => {
    const brand = await $('.app-shell__brand');
    await expect(brand).toBeDisplayed();
    await expect(brand).toHaveText('XiOpus');
    await expect($('.app-shell')).toBeDisplayed();
    await expect($('main.app-shell__pane--center')).toBeDisplayed();
  });

  it('默认视图显示导航与角色卡入口', async () => {
    const roleButton = await $('.app-shell__nav-button=角色卡');
    await expect(roleButton).toBeDisplayed();
    await roleButton.click();
    const characterPanel = await $$('.xi-character-panel');
    await expect(characterPanel.length).toBeGreaterThan(0);
  });

  it('CodeMirror 场景编辑区已挂载且可输入中文', async () => {
    const writingButton = await $('.app-shell__nav-button=写作');
    await writingButton.click();
    const editorContent = await $('.cm-content');
    await expect(editorContent).toBeDisplayed();
    await editorContent.click();
    await browser.keys(['沈', '砚']);
    await expect(editorContent).toHaveText(expect.stringContaining('沈砚'));
  });

  it('后端探测状态条显示已连接与 FTS5 可用', async () => {
    const probeStatus = await $('[data-testid="backend-probe"]');
    await expect(probeStatus).toBeDisplayed();
    await expect(probeStatus).toHaveText(expect.stringContaining('后端已连接'));
    await expect(probeStatus).toHaveText(expect.stringContaining('FTS5 可用'));
  });
});
