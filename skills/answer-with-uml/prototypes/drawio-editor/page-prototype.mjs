// Restore the trusted prototype shell after the stock renderer rebuilds a page.
export function restorePrototype(baseHtml, patchedHtml) {
  const csp = baseHtml.match(/<meta http-equiv="Content-Security-Policy"[^>]+>/)?.[0];
  const style = baseHtml.match(/<style>[\s\S]*?<\/style>/)?.[0];
  const shellStart = baseHtml.indexOf('<section class="prototype-lab"');
  const shellEnd = baseHtml.indexOf('<footer class="footer">', shellStart);
  const footerEnd = baseHtml.indexOf('</footer>', shellEnd) + '</footer>'.length;
  if (!csp || !style || shellStart < 0 || shellEnd < 0 || footerEnd < '</footer>'.length) throw new Error('无法恢复原型页面壳');
  const scripts = [...baseHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].slice(-2);
  if (scripts.length !== 2 || !scripts[0][1].includes('EDITOR_ORIGIN') || !scripts[1][1].includes('UMLPrototypeSource')) throw new Error('原型脚本不完整');
  return patchedHtml
    .replace(/<meta http-equiv="Content-Security-Policy"[^>]+>/, csp)
    .replace(/<style>[\s\S]*?<\/style>/, style)
    .replace(/<footer class="footer">[\s\S]*?<\/footer>/, baseHtml.slice(shellStart, footerEnd))
    .replace('</body>', `${scripts.map(script => script[0]).join('')}</body>`);
}
