/**
 * 构建编排：生成共享字体声明 → 构建 HTML → 校验（含数黑体标题字形）→ 必要时重建标题子集字体 → 再构建
 * --------------------------------------------------------------------------------------------
 * 用法:
 *   node tools/build-all.js            # 正常构建
 *   node tools/build-all.js --force    # 无条件重新生成数黑体标题子集（改标题/--force）
 *   node tools/build-all.js --check    # 只检查不生成（CI 用）
 *
 * 站点用到的全部正文/界面字体已改为 MyStatic 的共享全量分片（含西文全 script 与中文全字库），
 * 不再按站点字符集子集化生成；本脚本只负责从 vendor/fonts.manifest.json 生成 @font-face，
 * 以及数黑体标题字体的按需重建。缺字检查仍保留（覆盖范围来自共享字体清单 + 本地字体）。
 */
const { spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const NODE = process.execPath;

const args = process.argv.slice(2);
const FORCE = args.includes('--force');
const CHECK_ONLY = args.includes('--check');

function run(script, extraArgs = []) {
  return spawnSync(NODE, [script, ...extraArgs], { cwd: ROOT, stdio: 'inherit' }).status ?? 1;
}

function runPython(scriptPath) {
  const candidates = process.platform === 'win32'
    ? [['python', [scriptPath]], ['py', ['-3', scriptPath]]]
    : [['python3', [scriptPath]], ['python', [scriptPath]]];
  for (const [cmd, cmdArgs] of candidates) {
    const r = spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit' });
    if (r.error && r.error.code === 'ENOENT') continue;
    if (r.status === 0) return 0;
    console.log('[fonts] 生成失败，尝试安装 fonttools + brotli 后重试…');
    const pip = spawnSync(cmd, ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check',
      '--user', 'fonttools', 'brotli'], { cwd: ROOT, stdio: 'inherit' });
    if (pip.error || pip.status !== 0) return r.status ?? 1;
    return spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit' }).status ?? 1;
  }
  console.error('\n[fonts] 找不到可用的 Python。');
  return 127;
}

function genFonts() {
  return run(path.join(ROOT, 'tools/gen-fonts.mjs'));
}

function buildHtml() {
  return run(path.join(ROOT, 'build.js'));
}

function checkFonts(quiet = false, extraArgs = []) {
  const r = spawnSync(NODE, [
    path.join(ROOT, 'tools/check-fonts.js'),
    ...(quiet ? ['--json'] : []),
    ...extraArgs,
  ], { cwd: ROOT, stdio: quiet ? 'pipe' : 'inherit', encoding: 'utf8' });
  let report = null;
  if (quiet) {
    try { report = JSON.parse(r.stdout || 'null'); } catch { /* ignore */ }
  }
  return { ok: (r.status ?? 1) === 0, report };
}

let status = genFonts();
if (status !== 0) process.exit(status);

status = buildHtml();
if (status !== 0) process.exit(status);

// 数黑体标题字形（本地小字体，按标题实际字符子集化；出现新标题字形时自动重建）
const headingArgs = ['--headings'];
const headingCheck = checkFonts(true, headingArgs);
if (!headingCheck.report) {
  checkFonts(false, headingArgs);
  console.error('\n[fonts] 无法检查数黑体标题字形，停止构建。');
  process.exit(1);
}
if (CHECK_ONLY) {
  checkFonts(false, headingArgs);
  if (!headingCheck.ok) process.exit(1);
  const check = checkFonts(true);
  if (check.ok) { checkFonts(); process.exit(0); }
  checkFonts();
  process.exit(1);
}
if (headingCheck.report.missing.length || FORCE) {
  console.log(headingCheck.report.missing.length
    ? '\n[fonts] 数黑体标题发现新字形，正在自动更新子集…'
    : '\n[fonts] --force：重新生成数黑体标题子集…');
  const headingStatus = runPython('tools/build-heading-font.py');
  if (headingStatus !== 0) {
    console.error('\n[fonts] 数黑体标题子集生成失败，停止构建。');
    process.exit(headingStatus);
  }
  status = buildHtml();
  if (status !== 0) process.exit(status);
  const updated = checkFonts(true, headingArgs);
  if (!updated.report || !updated.ok || updated.report.missing.length) {
    checkFonts(false, headingArgs);
    console.error('\n[fonts] 数黑体标题子集更新后仍有缺字，停止构建。');
    process.exit(1);
  }
}
checkFonts(false, headingArgs);
const final = checkFonts(true);
if (final.ok) { checkFonts(); process.exit(0); }
checkFonts();
process.exit(1);
