<?php

use App\Models\User;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Spatie\Permission\PermissionRegistrar;

/**
 * Store the `user` morph alias wherever a polymorphic `*_type` column still holds `App\Models\User`
 * (credential-scope 13).
 *
 * ⚠️ THIS MIGRATION AND THE ALIAS IN `AppServiceProvider` ARE ONE CHANGE. Once `user => App\Models\User` is
 * in the morph map, every morph relation asks for `user`: spatie's `HasRoles::roles()` and `permissions()`,
 * Sanctum's `tokens()`, activitylog's `actions()`. A row still holding the class name is then invisible to the
 * relation that owns it, so the user would lose their roles and their token list without any error. Running
 * the alias without this migration causes that lockout. The flagship made the same move in
 * `2026_09_01_000400_store_morph_aliases_in_permission_tables`.
 *
 * ⚠️ WHY `shared/`: the permission tables (`shared/2026_08_12_002851_create_permission_tables`) live there,
 * because `shared/` is the estate's home for tables that are central AND per tenant. This host is single-tenant
 * today (no beam-tenancy), and beam-core registers `shared/` for its one central pass, so the rewrite runs there
 * and reaches every table, `personal_access_tokens.tokenable_type` included. If this host takes on
 * beam-tenancy, that package runs `shared/` in the tenant pass too
 * (`BeamTenancyServiceProvider::registerSharedMigrationsPath()`), and each tenant's own `model_has_roles` and
 * `model_has_permissions` are rewritten with no change here. The market starter ships the same code.
 *
 * Each pass rewrites ITS OWN tables only. On pgsql with schema-per-tenant, the tenant connection's
 * `search_path` is the tenant schema (stancl `PostgreSQLSchemaManager::makeConnectionConfig()`), and the
 * listing is scoped to the connection's current schema and schema-qualified, so the central pass never names
 * a tenant-only table and a tenant pass never writes central. On sqlite and mysql there is no current schema
 * (null), and the listing is the connection's own database.
 *
 * The flagship drives off the whole booted morph map. This migration handles ONE pair, the class this host
 * owns, because the package aliases already stored their aliases from the start. It covers every `*_type`
 * column, not just the two permission pivots, because this starter wrote the class name everywhere a user is
 * a morph. The columns are found, not listed, so a package table that a later repin adds is covered too.
 *
 * The rewrite is by value. Only `App\Models\User` becomes `user`, and nothing else is touched, so a column
 * whose name ends in `_type` but is not a morph never matches. A second `up()` finds no class names and does
 * nothing. `down()` maps `user` back. Nothing wrote `user` before the alias existed, so the round trip is exact.
 *
 * Out of scope: stored permission NAMES and token ABILITIES spelled `appmodelsuser.*`. This starter seeds
 * none, and neither can be reversed safely by value, because `down()` could not tell a rewritten `user.*`
 * from one the host authored.
 *
 * ⚠️ Deliberately no `enforceMorphMap`, as in the flagship. An unaliased model keeps writing its own class
 * name and keeps matching itself.
 */
return new class extends Migration
{
    private const ALIAS = 'user';

    public function up(): void
    {
        $this->rewrite(User::class, self::ALIAS);
    }

    public function down(): void
    {
        $this->rewrite(self::ALIAS, User::class);
    }

    private function rewrite(string $from, string $to): void
    {
        $schema = DB::connection()->getSchemaBuilder();
        $current = $schema->getCurrentSchemaName();

        foreach ($schema->getTableListing($current, schemaQualified: $current !== null) as $table) {
            foreach ($schema->getColumnListing($table) as $column) {
                if (Str::endsWith($column, '_type')) {
                    DB::table($table)->where($column, $from)->update([$column => $to]);
                }
            }
        }

        // spatie caches the permission set, not the `model_type` assignments, so this flush is defensive.
        // It is kept for the same reason as in the flagship: a registrar resolved before the rewrite must not
        // make a correct conversion read as "everyone lost their roles".
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
};
