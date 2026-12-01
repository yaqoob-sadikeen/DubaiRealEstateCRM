import type { CollectionConfig } from 'payload'
import { isAdminOrManager, staffOnly } from '@/access/crmAccess'

export const Developers: CollectionConfig = {
  slug: 'developers',
  admin: { group: 'Developer Portfolio', useAsTitle: 'name' },
  access: {
    create: isAdminOrManager,
    delete: isAdminOrManager,
    read: staffOnly,
    update: isAdminOrManager,
  },
  fields: [{ name: 'name', type: 'text', required: true, unique: true, index: true }],
  versions: true,
}
