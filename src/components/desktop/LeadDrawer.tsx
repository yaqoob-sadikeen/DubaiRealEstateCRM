'use client'

import { useState } from 'react'
import { Icon } from '@/components/Icon'
import { countryByIso, countryByName, countryForNationality, nationalityFlag } from '@/data/countries'
import { CountryPicker } from '@/components/CountryPicker'
import { useCountryPair } from '@/lib/use-country-pair'
import { areas, languages, Lead, Role, sources, type TeamMember } from '@/data/mockData'
import { DuplicateNotice, useDuplicateCheck } from '@/components/realestate/DuplicateNotice'
import { AgentPicker, BEDROOM_OPTIONS, FormSection, sameId } from '@/components/desktop/shared'

export function LeadDrawer({
  lead,
  role,
  currentUser,
  agents,
  onClose,
  onSave,
  onOpenLead,
}: {
  lead?: Lead
  role: Role
  currentUser: { id: string | number; name: string }
  agents: TeamMember[]
  onClose: () => void
  /** Resolves to an error message, or null when saved. */
  onSave: (lead: Lead) => Promise<string | null>
  /** Opens an existing lead (from the duplicate warning). */
  onOpenLead: (leadId: string) => void
}) {
  const [name, setName] = useState(lead?.name ?? '')
  const {
    phoneIso,
    legacyCode,
    countryCode,
    localNumber,
    residence,
    choosePhoneCountry,
    chooseResidence,
  } = useCountryPair({ phone: lead?.phone, residence: lead?.residence })
  const [phone, setPhone] = useState(localNumber)
  const [whatsappSame, setWhatsappSame] = useState(!lead?.whatsapp)
  const [whatsapp, setWhatsapp] = useState(lead?.whatsapp ?? '')
  const [email, setEmail] = useState(lead?.email ?? '')
  const [nationalityIso, setNationalityIso] = useState(
    countryForNationality(lead?.nationality)?.iso ?? '',
  )
  const [language, setLanguage] = useState(lead?.language ?? 'English')
  const [purpose, setPurpose] = useState<Lead['purpose']>(lead?.purpose ?? 'Investment')
  const [financing, setFinancing] = useState(lead?.financing ?? 'Unknown')
  const [goldenVisa, setGoldenVisa] = useState(lead?.goldenVisa ?? false)
  const [budgetMin, setBudgetMin] = useState(lead?.budgetMin ? String(lead.budgetMin) : '')
  const [budget, setBudget] = useState(lead?.budget ? String(lead.budget) : '')
  const [currency, setCurrency] = useState<Lead['currency']>(lead?.currency ?? 'AED')
  const [bedrooms, setBedrooms] = useState(lead?.bedrooms && lead.bedrooms !== 'Not specified' ? lead.bedrooms : '1 BR')
  const [selectedAreas, setSelectedAreas] = useState<string[]>(
    lead && lead.area !== 'Not specified' ? lead.area.split(',').map((a) => a.trim()).filter(Boolean) : [],
  )
  const [source, setSource] = useState(lead?.source ?? 'Bayut')
  const [sourceDetail, setSourceDetail] = useState(lead?.sourceDetail ?? '')
  const [agentId, setAgentId] = useState<string | number | null>(
    // Admins own no leads, so they always choose; managers and agents keep it by default.
    role === 'Agent' ? currentUser.id : (lead?.agentId ?? (role === 'Admin' ? null : currentUser.id)),
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const duplicates = useDuplicateCheck(`${countryCode} ${phone}`, email, lead?.id)
  // Adding a likely duplicate needs a second, deliberate click.
  const [duplicateConfirmed, setDuplicateConfirmed] = useState(false)
  const languageOptions = languages.includes(language) ? languages : [language, ...languages]
  const areaOptions = [...new Set([...areas, ...selectedAreas])]

  const save = async () => {
    const min = budgetMin ? Number(budgetMin) : null
    const max = budget ? Number(budget) : 0
    if (!name.trim()) return setError('Enter the client’s name.')
    if (phone.replace(/\D/g, '').length < 5) return setError('Enter a valid phone number.')
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Enter a valid email address.')
    if (!whatsappSame && whatsapp.replace(/\D/g, '').length < 5) {
      return setError('Enter the WhatsApp number, or tick “Same as phone number”.')
    }
    if ((min !== null && !(min >= 0)) || !(max >= 0)) return setError('Budgets must be positive numbers.')
    if (min && max && min > max) return setError('The minimum budget is higher than the maximum.')
    if (!lead && duplicates.length > 0 && !duplicateConfirmed) {
      setDuplicateConfirmed(true)
      return setError('This looks like an existing lead (see above). Press “Add lead” again to add it anyway.')
    }
    const nationality = countryByIso(nationalityIso)?.name ?? lead?.nationality ?? ''
    const agent = agents.find((member) => sameId(member.id, agentId)) ?? null
    if (role === 'Admin' && !agentId) return setError('Choose a manager or agent to own this lead.')
    const base: Lead =
      lead ??
      ({
        id: `new-${crypto.randomUUID()}`,
        stage: 'New',
        nextFollowUp: 'Not scheduled',
        nextFollowUpISO: null,
        lastContacted: 'No activity yet',
        overdue: false,
      } as Lead)
    setSaving(true)
    setError('')
    const result = await onSave({
      ...base,
      name: name.trim(),
      phone: `${countryCode} ${phone.trim()}`.trim(),
      whatsapp: whatsappSame ? '' : whatsapp.trim(),
      email: email.trim(),
      nationality,
      flag: nationalityFlag(nationality),
      residence,
      language,
      purpose,
      financing,
      goldenVisa,
      budget: max,
      budgetMin: min,
      currency,
      bedrooms,
      area: selectedAreas.join(', '),
      source,
      sourceDetail,
      // Nobody chosen: the lead stays with whoever adds it.
      agent: agent?.name ?? currentUser.name,
      agentId: agent?.id ?? currentUser.id,
    })
    setSaving(false)
    if (result) setError(result)
  }
  return (
    <>
      <button className="drawer-scrim" onClick={onClose} aria-label="Close" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={lead ? 'Edit lead' : 'Add lead'}>
        <div className="drawer-head">
          <div>
            <span>{lead ? 'EDIT CONTACT' : 'NEW CONTACT'}</span>
            <h2>{lead ? lead.name : 'Add a new lead'}</h2>
          </div>
          <button onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="drawer-body">
          <FormSection title="Contact" note="How can we reach them?">
            <div className="field full">
              <label htmlFor="lead-name">Full name</label>
              <input
                id="lead-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Priya Sharma"
              />
            </div>
            <div className="field full">
              <label>Phone number</label>
              <div className="phone-input">
                <CountryPicker
                  label="Country code"
                  display="dial"
                  value={phoneIso}
                  fallbackLabel={legacyCode}
                  onChange={choosePhoneCountry}
                />
                <input
                  placeholder="Phone number"
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                />
              </div>
            </div>
            <div className="field full">
              <label htmlFor="lead-whatsapp">WhatsApp number</label>
              {!whatsappSame && (
                <input
                  id="lead-whatsapp"
                  type="tel"
                  inputMode="tel"
                  value={whatsapp}
                  onChange={(event) => setWhatsapp(event.target.value)}
                  placeholder={`${countryCode || '+971'} 50 000 0000`}
                />
              )}
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={whatsappSame}
                  onChange={(event) => setWhatsappSame(event.target.checked)}
                />{' '}
                Same as phone number
              </label>
            </div>
            <div className="field full">
              <label htmlFor="lead-email">Email address</label>
              <input
                id="lead-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
              />
            </div>
          </FormSection>
          <FormSection title="Profile" note="Client background and preferences.">
            <div className="field">
              <label>Nationality</label>
              <CountryPicker
                label="Nationality"
                display="name"
                value={nationalityIso}
                fallbackLabel={lead?.nationality && !nationalityIso ? lead.nationality : 'Select'}
                onChange={setNationalityIso}
              />
            </div>
            <div className="field">
              <label>Country of residence</label>
              <CountryPicker
                label="Country of residence"
                display="name"
                value={countryByName(residence)?.iso ?? ''}
                fallbackLabel={residence}
                onChange={(iso) => chooseResidence(countryByIso(iso)!.name)}
              />
            </div>
            <div className="field">
              <label htmlFor="lead-language">Preferred language</label>
              <select id="lead-language" value={language} onChange={(event) => setLanguage(event.target.value)}>
                {languageOptions.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </div>
          </FormSection>
          <FormSection title="Requirements" note="What are they looking for?">
            <div className="field full">
              <label>Purpose</label>
              <div className="segmented">
                {(['Investment', 'End-use', 'Both'] as Lead['purpose'][]).map((option) => (
                  <button
                    type="button"
                    className={purpose === option ? 'active' : ''}
                    onClick={() => setPurpose(option)}
                    key={option}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label htmlFor="lead-financing">Financing</label>
              <select id="lead-financing" value={financing} onChange={(event) => setFinancing(event.target.value)}>
                <option>Cash</option>
                <option>Mortgage</option>
                <option>Unknown</option>
              </select>
            </div>
            <div className="field toggle-field">
              <label>Golden Visa interest</label>
              <button
                type="button"
                role="switch"
                aria-checked={goldenVisa}
                aria-label="Golden Visa interest"
                className={`toggle ${goldenVisa ? 'active' : ''}`}
                onClick={() => setGoldenVisa(!goldenVisa)}
              >
                <i />
              </button>
            </div>
            <div className="field">
              <label htmlFor="lead-budget-min">Budget min</label>
              <input
                id="lead-budget-min"
                type="number"
                min={0}
                inputMode="numeric"
                value={budgetMin}
                onChange={(event) => setBudgetMin(event.target.value)}
                placeholder="Optional"
              />
            </div>
            <div className="field">
              <label htmlFor="lead-budget">Budget max</label>
              <input
                id="lead-budget"
                type="number"
                min={0}
                inputMode="numeric"
                value={budget}
                onChange={(event) => setBudget(event.target.value)}
                placeholder="e.g. 2500000"
              />
            </div>
            <div className="field">
              <label htmlFor="lead-currency">Currency</label>
              <select
                id="lead-currency"
                value={currency}
                onChange={(event) => setCurrency(event.target.value as Lead['currency'])}
              >
                {['AED', 'USD', 'GBP', 'EUR', 'INR', 'LKR'].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="lead-bedrooms">Bedrooms</label>
              <select id="lead-bedrooms" value={bedrooms} onChange={(event) => setBedrooms(event.target.value)}>
                {(BEDROOM_OPTIONS.includes(bedrooms) ? BEDROOM_OPTIONS : [bedrooms, ...BEDROOM_OPTIONS]).map(
                  (item) => (
                    <option key={item}>{item}</option>
                  ),
                )}
              </select>
            </div>
            <div className="field full">
              <label>Preferred areas</label>
              <div className="tag-picker">
                {areaOptions.map((a) => (
                  <button
                    type="button"
                    aria-pressed={selectedAreas.includes(a)}
                    className={selectedAreas.includes(a) ? 'selected' : ''}
                    onClick={() =>
                      setSelectedAreas((current) =>
                        current.includes(a) ? current.filter((item) => item !== a) : [...current, a],
                      )
                    }
                    key={a}
                  >
                    {a}
                    {selectedAreas.includes(a) && <Icon name="x" size={12} />}
                  </button>
                ))}
              </div>
            </div>
          </FormSection>
          <FormSection title="Source & assignment" note="Where did this lead come from?">
            <div className="field">
              <label htmlFor="lead-source">Lead source</label>
              <select id="lead-source" value={source} onChange={(event) => setSource(event.target.value)}>
                {sources.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="lead-source-detail">Campaign or listing reference</label>
              <input
                id="lead-source-detail"
                value={sourceDetail}
                onChange={(event) => setSourceDetail(event.target.value)}
                placeholder="Optional"
              />
            </div>
            {role !== 'Agent' && (
              <div className="field full">
                <label>Assigned to</label>
                <AgentPicker value={agentId} agents={agents} onChange={(member) => setAgentId(member.id)} />
              </div>
            )}
          </FormSection>
          {duplicates.length > 0 && (
            <DuplicateNotice
              matches={duplicates}
              onOpen={(id) => {
                onClose()
                onOpenLead(id)
              }}
            />
          )}
        </div>
        <div className="drawer-footer">
          {error && (
            <p role="alert" className="mr-auto text-[length:calc(11px*var(--text-scale))] font-medium text-[var(--red-text)]">
              {error}
            </p>
          )}
          <button className="outline-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="primary-btn" onClick={() => void save()} disabled={saving}>
            {saving ? 'Saving…' : lead ? 'Save changes' : 'Add lead'}
          </button>
        </div>
      </aside>
    </>
  )
}
