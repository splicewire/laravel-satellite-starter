#!/usr/bin/env node
// The sitemap example's frame cache is scoped to the signed-in actor (frame-foundation HFC 05, build-qa REVIEW-HFC05-0013).
//
// What: in ONE tab with ONE shared QueryClient (beam-inertia's), user A loads the example and its manifest and rows are cached;
// A signs out and B signs in; B's render must never show A's rows or A's capabilities. Frame keys the manifest and rows by
// `transportScope(kit.transport)`, so this holds only if B's page reads through a different kit than A's.
//
// How: vite's SSR loader loads the REAL page with the REAL @schemastud/frame (only @inertiajs/react is stubbed, so the actor can
// change between renders). Server rendering never fetches, so "A's data is cached" is made by writing A's answers into the
// shared client under the exact keys A's own render registered, then rendering again. Each A/B claim has its positive control
// (A sees its own row and its create action), so a broken scope fails here instead of passing vacuously.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = '/resources/js/pages/examples/sitemap-resource.tsx';

const STUBS = {
    '@inertiajs/react': `import { createElement } from 'react';
        export const Head = ({ title }) => createElement('title', null, title);
        export const usePage = () => ({ props: { auth: { user: globalThis.__actor === null ? null : { id: globalThis.__actor } } } });
        export const Link = ({ href, children }) => createElement('a', { href }, children);
        export const router = { visit() {}, reload() {} };`,
};
const stubPlugin = {
    name: 'actor-scope-stubs',
    enforce: 'pre',
    resolveId: (id) => (Object.hasOwn(STUBS, id) ? '\0stub:' + id : null),
    load: (id) => (id.startsWith('\0stub:') ? STUBS[id.slice(6)] : null),
};

const server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false },
    resolve: { alias: [{ find: /^@\//, replacement: resolve(root, 'resources/js') + '/' }] },
    esbuild: { jsx: 'automatic' },
    plugins: [stubPlugin],
    optimizeDeps: { noDiscovery: true, include: [] },
    ssr: { external: ['react', 'react-dom', '@tanstack/react-query'], noExternal: ['@inertiajs/react'] },
});

let failed = 0;
const check = (name, cond, got) => {
    console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond || got === undefined ? '' : ': ' + JSON.stringify(got).slice(0, 400)));
    failed += cond ? 0 : 1;
};

try {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const Page = (await server.ssrLoadModule(PAGE)).default;
    const shared = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const props = {
        mode: 'list',
        id: null,
        listHref: '/examples/sitemap-resource',
        newHref: '/examples/sitemap-resource/new',
        detailHrefTemplate: '/examples/sitemap-resource/__id__',
    };
    const renderAs = (actor) => {
        globalThis.__actor = actor;
        return renderToStaticMarkup(
            createElement(QueryClientProvider, { client: shared }, createElement(Page, props)),
        );
    };
    const keys = () => shared.getQueryCache().getAll().map((q) => q.queryKey);
    const scopeOf = (key) => key.at(-1);
    // the shell's queries as one actor's render registered them (frame's keys start 'frame' and end in the transport scope)
    const frameKeys = (before) => keys().filter((k) => k[0] === 'frame' && !before.has(JSON.stringify(k)));
    const seen = () => new Set(keys().map((k) => JSON.stringify(k)));
    const manifestFor = (create) => ({
        realm: 'session',
        contexts: {
            sitemap: {
                label: 'Sitemap',
                singularLabel: 'link',
                can: { viewAny: true, view: true, create },
                // the per-node render contexts laravel-frame's manifest carries: the row's label is a list column
                byNode: { '': {}, label: { 'list-column': { participates: true } } },
                inherits: {},
                known: ['list-column'],
                actions: [],
            },
        },
        resources: [],
    });
    const ROW_A = 'only-a-can-see-this-row';
    // frame's list page as laravel-frame serves it
    const pageOf = (rows) => ({ data: rows, meta: { current_page: 1, last_page: 1, per_page: 25, total: rows.length }, links: {} });
    // write `data` under every frame key this actor's render left pending, matched by what the key names
    const answer = (registered, match, data) => {
        const hit = registered.filter((k) => match(k) && shared.getQueryState(k)?.status !== 'success');
        hit.forEach((k) => shared.setQueryData(k, data));
        return hit;
    };

    // ── A: first render registers A's manifest read; A's manifest arrives (A may create)
    let before = seen();
    const aFirst = renderAs(1);
    let aKeys = frameKeys(before);
    const aManifest = answer(aKeys, (k) => JSON.stringify(k).includes('manifest'), manifestFor(true));
    check('A: the first render waits for its manifest', aFirst.includes('Loading') || aManifest.length > 0, aFirst.slice(0, 300));
    check("A: its render registered exactly one manifest read", aManifest.length === 1, aKeys);
    const scopeA = scopeOf(aManifest[0] ?? []);

    // ── A: second render shows the list; A's rows arrive
    before = seen();
    renderAs(1);
    aKeys = aKeys.concat(frameKeys(before));
    const aRows = answer(aKeys, (k) => k.includes('sitemap') && !JSON.stringify(k).includes('manifest') && !JSON.stringify(k).includes('schema'), pageOf([{ id: 'a1', label: ROW_A, href: '/a', order: 1 }]));
    check("A: its list registered a rows read in A's scope", aRows.length > 0 && aRows.every((k) => scopeOf(k) === scopeA), aKeys);
    const aSeen = renderAs(1);
    check("A (control): A's own row is on A's screen", aSeen.includes(ROW_A), aSeen.slice(0, 600));

    // ── B signs in, same tab, same client
    before = seen();
    const bFirst = renderAs(2);
    const bKeys = frameKeys(before);
    check("B: never shown A's rows", !bFirst.includes(ROW_A), bFirst.slice(0, 600));
    check("B: does not start from A's manifest (it waits for its own)", !bFirst.includes(ROW_A) && bFirst.includes('Loading'), bFirst.slice(0, 600));
    check('B: every frame read B registered is in a scope other than A\'s', bKeys.length > 0 && bKeys.every((k) => scopeOf(k) !== scopeA), bKeys);

    // ── B's own manifest arrives (B may NOT create); B renders its list
    answer(bKeys, (k) => JSON.stringify(k).includes('manifest'), manifestFor(false));
    before = seen();
    const bList = renderAs(2);
    const bMore = frameKeys(before);
    check("B: with its own manifest, still never A's rows", !bList.includes(ROW_A), bList.slice(0, 600));
    check("B: its rows read is its own (not A's key)", bMore.every((k) => scopeOf(k) !== scopeA), bMore);

    // capabilities: A's create action is drawn for A and not for B (B's manifest says create: false)
    const createAffordance = (html) => /New link|>New</.test(html);
    check("A (control): A's create action is drawn from A's manifest", createAffordance(aSeen), aSeen.slice(0, 600));
    check("B: A's create capability does not reach B", !createAffordance(bList), bList.slice(0, 600));

    // ── A signs back in: A's own cache is still A's (no cross-wiring the other way)
    const aAgain = renderAs(1);
    check("A again: A's row, from A's scope", aAgain.includes(ROW_A), aAgain.slice(0, 300));
} catch (e) {
    failed++;
    console.log('FAIL the check threw: ' + (e?.stack ?? e));
} finally {
    await server.close();
}

console.log(failed ? `actor scope: ${failed} FAILED` : 'actor scope: ALL OK');
process.exit(failed ? 1 : 0);
