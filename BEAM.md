---
satellite: laravel-beam-starter
variant: inertia-react
adopts: [account]
deviations:
  - branch: auth
    status: partial
    flows: [register]
    package: splicewire/laravel-beam-accounts
    note: >-
      This host serves no registration surface. /register is answered by beam-ux
      PublicEntryController, which aborts 404 (PublicEntryController.php:129 in the measured
      install). Since browser-journeys ticket 33, AuthPagesTest "renders the registration page"
      asserts assertPathIs('/register') and the data-test="register-user-button" hook
      (AuthPagesTest.php:39-44), so on this host it fails by design, not as a defect. Before ticket 33 it
      asserted only assertNoConsoleLogs() and passed on the 404 page. Measured in whiffletree space
      bj33tw on this host at 4947bf1f, with accounts bb99fda2 (base) and e78ba552 (ticket 33
      on it): browser-journeys ticket 33 hosts4/RESULT.md sha256 90c4b790f75f728bc17099506c989b946fc0857dba04647fd9feff7a0247ae17. Root ruling e435d91d. The declared leaf
      auth.register has no descendant flow keys, so the skip is exactly this 1 case.
      teams.team-of-one, which also drives /register, is red on both sides and is not declared
      here.
deltas: []
---

# laravel-beam-starter — Beam Manifest

This manifest identifies `splicewire/laravel-beam-starter`, the beam-tier application template.
An application created from it must set `satellite` to its own identity and review the adopted
surfaces and deviations for its deployment.

The manifest follows the beam runbook's `references/conformance.md`: it records intentional
departures and detected base-flow gaps. The empty lists above do not attest to a completed
behavior sweep or a clean aggregate doctor report.

## Account schema ownership

The starter owns its committed auth migrations. The package's full auth migration estate is
deliberately excluded by `config/beam/accounts.php`; account functionality and the package's
teams estate remain adopted. That publishing choice does not declare an account flow omitted.
