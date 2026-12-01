import type { CollectionConfig } from 'payload'
import { isAdminOrManager, staffOnly } from '@/access/crmAccess'

export const Announcements: CollectionConfig = {
  slug: 'announcements',
  admin: {
    group: 'CRM',
    useAsTitle: 'title',
    defaultColumns: ['title', 'audience', 'team', 'createdAt'],
  },
  access: {
    create: isAdminOrManager,
    delete: isAdminOrManager,
    read: staffOnly,
    update: isAdminOrManager,
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'message', type: 'textarea', required: true },
    {
      name: 'audience',
      type: 'select',
      required: true,
      defaultValue: 'company',
      options: ['company', 'team'],
    },
    { name: 'team', type: 'relationship', relationTo: 'teams' },
    { name: 'author', type: 'relationship', relationTo: 'users', required: true },
  ],
  versions: true,
}
