import type { CollectionConfig } from 'payload'
import { isAdmin, staffOnly, teamManagersOnly } from '@/access/crmAccess'

export const Teams: CollectionConfig = {
  slug: 'teams',
  admin: { group: 'CRM', useAsTitle: 'name', defaultColumns: ['name', 'managers', 'agents'] },
  access: {
    create: isAdmin,
    delete: isAdmin,
    read: staffOnly,
    update: teamManagersOnly,
  },
  fields: [
    { name: 'name', type: 'text', required: true, index: true },
    { name: 'managers', type: 'relationship', relationTo: 'users', hasMany: true },
    { name: 'agents', type: 'relationship', relationTo: 'users', hasMany: true },
  ],
  versions: true,
}
