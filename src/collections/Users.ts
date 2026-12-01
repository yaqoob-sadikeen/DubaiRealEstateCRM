import type { CollectionConfig } from 'payload'
import { isAdmin, isAdminField, ownProfileOrAdmin, userDirectory } from '@/access/crmAccess'

export const Users: CollectionConfig = {
  slug: 'users',
  auth: {
    maxLoginAttempts: 5,
    lockTime: 10 * 60 * 1000,
    tokenExpiration: 8 * 60 * 60,
  },
  admin: {
    group: 'CRM',
    useAsTitle: 'name',
    defaultColumns: ['name', 'email', 'role', 'team', 'active'],
  },
  access: {
    create: isAdmin,
    delete: isAdmin,
    read: userDirectory,
    update: ownProfileOrAdmin,
  },
  fields: [
    { name: 'name', type: 'text', required: true, index: true },
    {
      name: 'role',
      type: 'select',
      required: true,
      defaultValue: 'agent',
      saveToJWT: true,
      options: ['admin', 'manager', 'agent'],
      access: { create: isAdminField, update: isAdminField },
    },
    {
      name: 'team',
      type: 'relationship',
      relationTo: 'teams',
      saveToJWT: true,
      access: { create: isAdminField, update: isAdminField },
    },
    { name: 'active', type: 'checkbox', defaultValue: true },
    {
      name: 'languages',
      type: 'select',
      hasMany: true,
      options: ['English', 'Arabic', 'Hindi', 'Sinhala', 'Tamil', 'Gujarati', 'Russian'],
    },
  ],
  versions: false,
}
