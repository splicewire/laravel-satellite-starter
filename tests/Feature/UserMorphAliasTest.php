<?php

// credential-scope 13: the starter never aliased App\Models\User in its morph map, so the permission cascade derived
// `appmodelsuser.*` names for the user where the flagship derives `user.*` (ADR-0118: a permission name's prefix is the
// model's morph alias, derived, never authored). The widest token set offered `appmodelsuser.view`, not the `user.view`
// that `routes/api.php` documents. The user is now aliased `user`, and a migration rewrites every stored `*_type` that
// still holds the class name, so no role, token or activity row goes invisible behind the alias.

use App\Models\User;
use Illuminate\Database\Eloquent\Relations\Relation;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Rushing\PermissionCascade\Authorization\CredentialScopeGate;
use Rushing\PermissionCascade\Support\PermissionNamer;

uses(Tests\TestCase::class, RefreshDatabase::class);

function cs13Migration(): object
{
    return require base_path('database/migrations/shared/2026_12_12_000000_store_the_user_morph_alias.php');
}

it('aliases the user model as user, the way the flagship does', function () {
    expect((new User)->getMorphClass())->toBe('user')
        ->and(Relation::getMorphedModel('user'))->toBe(User::class);
});

it('offers user names, never appmodelsuser names, in the widest token set', function () {
    $names = app(CredentialScopeGate::class)->offerableNames();

    expect($names)->toContain('user.view', 'user.update')
        ->and(array_values(array_filter($names, fn (string $name) => str_starts_with($name, 'appmodelsuser'))))->toBe([]);
});

it('derives the user permission names the API routes document', function () {
    $user = User::factory()->create();

    expect(app(PermissionNamer::class)->assemble(User::class, 'view'))->toBe('user.view')
        ->and(app(PermissionNamer::class)->assemble($user, 'update'))->toBe('user.'.$user->getKey().'.update');
});

it('rewrites every stored App\Models\User type to user, and back on rollback', function () {
    $user = User::factory()->create();
    $class = User::class;
    $otherClass = 'Splicewire\\Beam\\Taxonomy\\Models\\Tag';

    // Seed the rows a pre-alias host holds: each one written under the class name.
    $tokenId = $user->createToken('legacy', ['users.view'])->accessToken->id;
    DB::table('personal_access_tokens')->where('id', $tokenId)->update(['tokenable_type' => $class]);
    $roleId = (string) Str::uuid();
    DB::table('roles')->insert(['id' => $roleId, 'name' => 'cs13-role', 'guard_name' => 'web']);
    DB::table('model_has_roles')->insert(['role_id' => $roleId, 'model_type' => $class, 'model_id' => $user->id]);
    $permissionId = (string) Str::uuid();
    DB::table('permissions')->insert(['id' => $permissionId, 'name' => 'cs13.permission', 'guard_name' => 'web']);
    DB::table('model_has_permissions')->insert(['permission_id' => $permissionId, 'model_type' => $class, 'model_id' => $user->id]);
    $activityId = DB::table('activity_log')->insertGetId([
        'description' => 'cs13', 'causer_type' => $class, 'causer_id' => $user->id, 'subject_type' => $otherClass, 'subject_id' => 1,
    ]);

    $stored = fn () => [
        'token' => DB::table('personal_access_tokens')->where('id', $tokenId)->value('tokenable_type'),
        'role' => DB::table('model_has_roles')->where('role_id', $roleId)->value('model_type'),
        'permission' => DB::table('model_has_permissions')->where('permission_id', $permissionId)->value('model_type'),
        'causer' => DB::table('activity_log')->where('id', $activityId)->value('causer_type'),
        'subject' => DB::table('activity_log')->where('id', $activityId)->value('subject_type'),
    ];

    // Under the alias, a class-name row is invisible to the relation that owns it.
    expect($user->roles()->count())->toBe(0)
        ->and($user->tokens()->count())->toBe(0);

    $migration = cs13Migration();
    assert(method_exists($migration, 'up') && method_exists($migration, 'down'));
    $migration->up();

    expect($stored())->toBe(['token' => 'user', 'role' => 'user', 'permission' => 'user', 'causer' => 'user', 'subject' => $otherClass])
        ->and($user->roles()->count())->toBe(1)
        ->and($user->tokens()->count())->toBe(1);

    $migration->up();
    expect($stored())->toBe(['token' => 'user', 'role' => 'user', 'permission' => 'user', 'causer' => 'user', 'subject' => $otherClass]);

    $migration->down();

    expect($stored())->toBe(['token' => $class, 'role' => $class, 'permission' => $class, 'causer' => $class, 'subject' => $otherClass]);
});

// The rewrite lives in shared/, beside the permission tables, as in the market starter. This host is single-tenant
// (no beam-tenancy), and beam-core registers shared/ for its one central pass, so that pass is what runs it.
it('ships the rewrite in shared/, which this single-tenant host migrates through beam-core', function () {
    $shared = database_path('migrations/shared');

    expect(is_file($shared.'/2026_12_12_000000_store_the_user_morph_alias.php'))->toBeTrue()
        ->and(is_file(database_path('migrations/2026_12_12_000000_store_the_user_morph_alias.php')))->toBeFalse()
        ->and(class_exists('Splicewire\Beam\Tenancy\BeamTenancyServiceProvider'))->toBeFalse()
        ->and(app('migrator')->paths())->toContain($shared)
        ->and(DB::table('migrations')->where('migration', '2026_12_12_000000_store_the_user_morph_alias')->exists())->toBeTrue();
});
