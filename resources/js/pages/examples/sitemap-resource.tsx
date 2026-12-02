import { Head, Link, router, usePage } from '@inertiajs/react';
import { useMemo } from 'react';
import {
    DefaultFormBody,
    EditShell,
    FrameActionError,
    ListShell,
    createFrameKit,
} from '@schemastud/frame';
import type { FormBodySlotProps, FrameKit } from '@schemastud/frame';
import { Button } from '@schemastud/ui';
import { useHostMessages } from '@/lib/messages';
import type { SitemapExamplePageData } from '@/generated/App/Data/Pages';

/** laravel-frame's socket on this host: config/frame.php sets no prefix, so it serves at the package's default `frame`. */
const FRAME_PREFIX = '/frame';

function ExampleFormBody(props: FormBodySlotProps) {
    const messages = useHostMessages();
    // Presentation labels only; the served schema, field names and validation rules are preserved.
    const schema = useMemo(() => {
        // the form's field titles, through the seam (they were a module-level map of literals: copy the ratchet's scanner does
        // not count); inside the memo, which follows the messages, so a language switch re-reads them
        const fieldTitles: Record<string, string> = {
            id: messages.t('sitemap_example.field_id'),
            label: messages.t('sitemap_example.field_label'),
            href: messages.t('sitemap_example.field_path'),
            order: messages.t('sitemap_example.field_order'),
            externalUrl: messages.t('sitemap_example.field_external_url'),
        };

        return {
            ...props.schema,
            title: messages.t('sitemap_example.form_title'),
            properties: Object.fromEntries(
                Object.entries(props.schema.properties ?? {}).map(
                    ([name, field]) => [
                        name,
                        { ...field, title: fieldTitles[name] ?? field.title },
                    ],
                ),
            ),
        };
    }, [props.schema, messages]);

    return <DefaultFormBody {...props} schema={schema} />;
}

/**
 * One kit per signed-in actor for this socket, kept at module scope: frame owns the session transport (CSRF, FrameActionError
 * on any non-2xx), the primitives and slots, the schema fetch and the manifest read. `can` is frame's default: reads true,
 * `create` from the actor's manifest. `update` is never asked here (the detail is read-only), and the writable /sitemap
 * console keeps authoring.
 *
 * Keyed by actor because a kit's transport IS its cache scope (frame keys the manifest and rows by `transportScope(transport)`
 * in the app's one shared QueryClient): a sign-out and a sign-in as someone else in the same tab must get a new transport, or
 * the second actor would read the first one's cached manifest (capabilities) and rows.
 */
const kits = new Map<string, FrameKit>();

function frameFor(actor: string): FrameKit {
    let kit = kits.get(actor);

    if (!kit) {
        kit = createFrameKit({
            prefix: FRAME_PREFIX,
            editSlots: { FormBody: ExampleFormBody },
        });
        kits.set(actor, kit);
    }

    return kit;
}

/** Existing app chrome and QueryClient surround this small host-owned Frame consumer. */
export default function SitemapExample(page: SitemapExamplePageData) {
    const messages = useHostMessages();
    const { auth } = usePage<{
        auth: { user: { id: string | number } | null };
    }>().props;
    const frame = frameFor(auth.user ? String(auth.user.id) : 'guest');
    const manifest = frame.useManifest();
    const sourceContext = manifest.data?.contexts.sitemap;
    const context = useMemo(
        () =>
            sourceContext
                ? {
                      ...sourceContext,
                      // the record NOUN Frame composes into its own phrases ('New link', …). Its LIMIT, stated: a bare noun cannot
                      // carry gender, case or a plural; Frame's composition owns that (its package localization), not this host
                      singularLabel: messages.t(
                          'sitemap_example.singular_label',
                      ),
                  }
                : undefined,
        [sourceContext, messages],
    );

    return (
        <div className="space-y-6 p-6">
            <Head title={messages.t('sitemap_example.title')} />
            <div className="flex items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-semibold">
                        {messages.t('sitemap_example.title')}
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        {messages.t('sitemap_example.intro')}
                    </p>
                </div>
                {page.mode !== 'list' && (
                    <Link href={page.listHref}>
                        {messages.t('sitemap_example.back_to_list')}
                    </Link>
                )}
            </div>
            {manifest.isPending ? (
                <p>{messages.t('sitemap_example.loading_permissions')}</p>
            ) : manifest.isError ? (
                <div role="alert">
                    <p>
                        {manifest.error instanceof FrameActionError
                            ? messages.t('sitemap_example.request_failed', {
                                  method: 'GET',
                                  url: `${FRAME_PREFIX}/manifest`,
                                  status: manifest.error.status,
                              })
                            : manifest.error.message}
                    </p>
                    <Button onClick={() => void manifest.refetch()}>
                        {messages.t('sitemap_example.retry_permissions')}
                    </Button>
                </div>
            ) : !context ? (
                <p role="alert">{messages.t('sitemap_example.unavailable')}</p>
            ) : (
                <frame.Provider>
                    {page.mode === 'list' ? (
                        <ListShell
                            resource="sitemap"
                            columns={[]}
                            manifest={context}
                            onOpen={(row) => {
                                // @schemastud/frame 0.4.1 types the opened row as this resource's row Data
                                // (SitemapData), which declares no `id`; the wire row still carries the record
                                // key (SitemapWriteAuthorizationTest asserts `data.id`), and a new record opens
                                // as `{ id: null }`. Read the key from the wire shape.
                                const id = (row as Record<string, unknown>).id;
                                router.visit(
                                    id === null || id === undefined
                                        ? page.newHref
                                        : page.detailHrefTemplate.replace(
                                              '__id__',
                                              encodeURIComponent(String(id)),
                                          ),
                                );
                            }}
                        />
                    ) : (
                        <EditShell
                            key={`${page.mode}:${page.id}`}
                            resource="sitemap"
                            id={page.mode === 'create' ? null : page.id}
                            manifest={context}
                            container="page"
                            readOnly={page.mode === 'read'}
                            schemaPurpose={
                                page.mode === 'read' ? 'read' : 'write'
                            }
                            onSaved={() => router.visit(page.listHref)}
                            onCancel={() => router.visit(page.listHref)}
                        />
                    )}
                </frame.Provider>
            )}
        </div>
    );
}
