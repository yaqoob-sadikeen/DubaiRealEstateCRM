import type { CollectionConfig } from 'payload'
import { staffOnly, teamOnly } from '@/access/crmAccess'

export const Activities: CollectionConfig = {
  slug: 'activities',
  admin: {
    group: 'CRM',
    useAsTitle: 'summary',
    defaultColumns: ['type', 'lead', 'author', 'occurredAt'],
  },
  access: { create: staffOnly, delete: teamOnly, read: teamOnly, update: teamOnly },
  fields: [
    { name: 'summary', type: 'text', required: true },
    {
      name: 'type',
      type: 'select',
      required: true,
      options: ['note', 'call', 'whatsapp', 'email', 'meeting', 'viewing'],
    },
    { name: 'notes', type: 'textarea' },
    { name: 'occurredAt', type: 'date', required: true, index: true },
    { name: 'lead', type: 'relationship', relationTo: 'leads', required: true, index: true },
    { name: 'author', type: 'relationship', relationTo: 'users', required: true },
    { name: 'team', type: 'relationship', relationTo: 'teams', required: true, index: true },
  ],
  versions: false,
}
