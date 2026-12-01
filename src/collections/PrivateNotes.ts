import type { CollectionConfig } from 'payload'
import { ownPrivateNotes, staffOnly } from '@/access/crmAccess'

export const PrivateNotes: CollectionConfig = {
  slug: 'private-notes',
  admin: { hidden: true, useAsTitle: 'title' },
  access: {
    create: staffOnly,
    delete: ownPrivateNotes,
    read: ownPrivateNotes,
    update: ownPrivateNotes,
  },
  fields: [
    { name: 'title', type: 'text', defaultValue: 'Private lead note' },
    { name: 'body', type: 'textarea', required: true },
    { name: 'lead', type: 'relationship', relationTo: 'leads', required: true, index: true },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true },
  ],
  versions: true,
}
