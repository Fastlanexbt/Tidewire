import type { MeView } from '@tidewire/core';
import type { AccountOption } from '@/components/app/user-menu';

/** The person's accounts for the account menu's switcher. */
export function accountOptions(me: MeView): AccountOption[] {
  return me.memberships.map((m) => ({
    id: m.org.id,
    name: m.org.name,
    type: m.org.accountType,
    active: m.org.id === me.activeOrgId,
  }));
}
