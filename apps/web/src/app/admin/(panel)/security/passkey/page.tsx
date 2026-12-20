"use client";
import { PageHeader, Panel } from "@/components/admin/ui";
export default function PasskeyPage() { return <><PageHeader eyebrow="Security" title="Passkeys" sub="Use a device-bound credential for future sign-ins and password-change verification." /><Panel title="Passkey management"><p className="text-sm text-muted">Passkey enrollment is available after the WebAuthn origin and RP ID are configured for the official QUANTORA domain. Until then, password changes remain protected by verified 2FA and recovery codes; no unverified passkey state is shown.</p></Panel></>; }
