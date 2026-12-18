import { readFileSync } from 'node:fs';

// The desktop can paint the same mark before the renderer module graph and
// its stylesheets arrive. Keep the ordinary stylesheet imports for React.
export function firstPaintAssets() {
  return {
    name: 'codebuddy-first-paint',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!html.includes('class="startup-loader first-paint"')) return html;
        const read = name => readFileSync(new URL('../src/' + name, import.meta.url));
        const css = read('styles/startup-loader.css').toString().replace(
          '@import "../components/codepro/welcome-orbit.css";',
          () => read('components/codepro/welcome-orbit.css').toString()
        );
        const mark = read('images/mark.png').toString('base64');
        const styles = [];
        // Body stylesheets block subsequent content. Place them after the
        // startup markup, but before any deferred renderer module executes.
        return html.replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/g, link => {
          styles.push(link);
          return '';
        }).replace('</head>', () => '<style>' + css + '</style></head>')
          .replace(/(<img class="welcome-orbit-mark" src=")[^"]+"/, '$1data:image/png;base64,' + mark + '"')
          .replace('</body>', () => styles.join('\n') + '</body>');
      },
    },
  };
}
