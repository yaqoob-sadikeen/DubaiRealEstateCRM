import type { CollectionConfig } from 'payload'
import { isAdminOrManager, staffOnly } from '@/access/crmAccess'

export const Projects: CollectionConfig = {
  slug: 'projects',
  admin: {
    group: 'Developer Portfolio',
    useAsTitle: 'name',
    defaultColumns: ['name', 'developer', 'area', 'status'],
  },
  access: {
    create: isAdminOrManager,
    delete: isAdminOrManager,
    read: staffOnly,
    update: isAdminOrManager,
  },
  fields: [
    { name: 'name', type: 'text', required: true, index: true },
    {
      name: 'developer',
      type: 'relationship',
      relationTo: 'developers',
      required: true,
      index: true,
    },
    { name: 'area', type: 'text' },
    {
      name: 'status',
      type: 'select',
      defaultValue: 'active',
      options: ['active', 'sold-out', 'archived'],
    },
    { name: 'summary', type: 'textarea' },
  ],
  versions: true,
}
