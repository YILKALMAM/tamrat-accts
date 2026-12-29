import React, { useEffect, useState } from 'react';
import {
  createOrder,
  deletePackage,
  listCustomersSummary,
  listPackages,
  upsertPackage,
} from '../../lib/firestoreStore';
import { parseUserFriendlyError } from '../../lib/firebase';
import {
  ConfirmModal,
  EmptyState,
  ErrorNotice,
  ExampleLabel,
  SuccessNotice,
  formatBandwidth,
  formatEtb,
  formatStorage,
} from './shared';
import { Plus, Pencil, Trash2, X } from 'lucide-react';

interface HwPackagesProps {
  uid: string;
  role: 'admin' | 'customer';
  displayName: string;
  onOrderCreated?: () => void;
}

const CATEGORY_TABS = [
  { key: 'all', label: 'All' },
  { key: 'compute', label: 'Compute' },
  { key: 'storage', label: 'Storage' },
  { key: 'connectivity', label: 'Connectivity' },
  { key: 'bundle', label: 'Bundles' },
];

const CATEGORY_LABELS: Record<string, string> = {
  compute: 'Compute',
  storage: 'Storage',
  connectivity: 'Connectivity',
  bundle: 'Bundle',
};

const emptyForm = {
  name: '',
  category: 'compute',
  description: '',
  vcpu: '4',
  ramGb: '16',
  storageGb: '0',
  iops: '0',
  bandwidthMbps: '0',
  dataTransferGb: '0',
  billingCycle: 'monthly',
  priceEtb: '6500',
  overagePriceEtb: '0',
  overageUnit: '',
  slaText: '99.9% uptime target',
};

export const HwPackages: React.FC<HwPackagesProps> = ({ uid, role, displayName, onOrderCreated }) => {
  const [packages, setPackages] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [tab, setTab] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editPkg, setEditPkg] = useState<any | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const [choosePkg, setChoosePkg] = useState<any | null>(null);
  const [chosenCustomerId, setChosenCustomerId] = useState('');
  const [ordering, setOrdering] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const pkgs = await listPackages(role);
      setPackages(pkgs || []);
      if (role === 'admin') {
        const custs = await listCustomersSummary();
        const list = custs || [];
        setCustomers(list);
        if (list.length > 0 && !chosenCustomerId) {
          setChosenCustomerId(list[0].id);
        }
      }
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not load packages. Refresh the page and try again.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [role]);

  const openAdd = () => {
    setEditPkg(null);
    setForm(emptyForm);
    setShowForm(true);
  };

  const openEdit = (p: any) => {
    setEditPkg(p);
    setForm({
      name: p.name,
      category: p.category,
      description: p.description,
      vcpu: String(p.vcpu || 0),
      ramGb: String(p.ramGb || 0),
      storageGb: String(p.storageGb || 0),
      iops: String(p.iops || 0),
      bandwidthMbps: String(p.bandwidthMbps || 0),
      dataTransferGb: String(p.dataTransferGb || 0),
      billingCycle: p.billingCycle || 'monthly',
      priceEtb: String(p.priceEtb || 0),
      overagePriceEtb: String(p.overagePriceEtb || 0),
      overageUnit: p.overageUnit || '',
      slaText: p.slaText || '99.9% uptime target',
    });
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        ...form,
        vcpu: Number(form.vcpu),
        ramGb: Number(form.ramGb),
        storageGb: Number(form.storageGb),
        iops: Number(form.iops),
        bandwidthMbps: Number(form.bandwidthMbps),
        dataTransferGb: Number(form.dataTransferGb),
        priceEtb: Number(form.priceEtb),
        overagePriceEtb: Number(form.overagePriceEtb),
      };
      if (editPkg) {
        await upsertPackage(payload, editPkg.id);
        setNotice(`${form.name} has been updated.`);
      } else {
        await upsertPackage(payload);
        setNotice(`${form.name} has been added.`);
      }
      setShowForm(false);
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not save the package. Check all fields and try again.'));
    } finally {
      setSaving(false);
    }
  };

  const handleChooseConfirm = async () => {
    if (!choosePkg) return;
    setOrdering(true);
    setError(null);
    try {
      let targetUid = uid;
      let targetName = displayName;
      if (role === 'admin' && customers.length > 0) {
        const picked = customers.find((c) => c.id === chosenCustomerId) || customers[0];
        if (picked) {
          targetUid = picked.ownerUid || uid;
          targetName = picked.name;
        }
      }
      await createOrder(targetUid, targetName, choosePkg);
      setNotice(`Order placed for ${choosePkg.name}. It is now waiting at step 1 (Ordered).`);
      setChoosePkg(null);
      if (onOrderCreated) onOrderCreated();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not place the order. Refresh and try again.'));
    } finally {
      setOrdering(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await deletePackage(deleteTarget.id);
      setNotice(
        res?.archived
          ? `${deleteTarget.name} was archived because past orders reference it.`
          : `${deleteTarget.name} was deleted.`
      );
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(parseUserFriendlyError(err, 'Could not delete this package.'));
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const filtered = tab === 'all' ? packages : packages.filter((p) => p.category === tab);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
            {role === 'admin' ? 'Packages' : 'Buy Packages'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Simple plans for CPU, RAM, storage, and network connectivity in Ethiopian Birr (ETB).
          </p>
        </div>
        {role === 'admin' && (
          <button
            onClick={openAdd}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add package
          </button>
        )}
      </div>

      <ErrorNotice message={error} onDismiss={() => setError(null)} />
      <SuccessNotice message={notice} onDismiss={() => setNotice(null)} />

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {CATEGORY_TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
              tab === t.key
                ? 'bg-[#0F172A] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-64 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No packages in this group yet"
          description={
            role === 'admin'
              ? 'Click "Add package" to create a new Compute, Storage, Connectivity, or Bundle plan.'
              : 'No packages are available in this group right now. Try selecting "All" above.'
          }
          actionLabel={role === 'admin' ? 'Add package' : 'Show all packages'}
          onAction={() => (role === 'admin' ? openAdd() : setTab('all'))}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((p) => {
            const specs: string[] = [];
            if (p.vcpu > 0) specs.push(`${p.vcpu} vCPU`);
            if (p.ramGb > 0) specs.push(`${p.ramGb} GB RAM`);
            if (p.storageGb > 0) specs.push(`${formatStorage(p.storageGb)} storage`);
            if (p.iops > 0) specs.push(`${p.iops.toLocaleString()} IOPS`);
            if (p.bandwidthMbps > 0) specs.push(`${formatBandwidth(p.bandwidthMbps)} link`);
            if (p.dataTransferGb > 0) specs.push(`${formatStorage(p.dataTransferGb)} transfer/mo`);

            return (
              <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-slate-700">{CATEGORY_LABELS[p.category] || p.category}</span>
                    <ExampleLabel show={p.isExample} />
                  </div>
                  <h2 className="text-xl font-semibold text-slate-900 mt-2">{p.name}</h2>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">{p.description}</p>

                  <div className="mt-4 pt-4 border-t border-slate-100">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Included</p>
                    <ul className="mt-2 space-y-1.5 text-sm text-slate-800 tabular-nums">
                      {specs.map((line) => (
                        <li key={line}>• {line}</li>
                      ))}
                      <li className="text-slate-500">• {p.slaText}</li>
                    </ul>
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-slate-100">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-2xl font-semibold text-slate-900 tabular-nums">
                      {formatEtb(p.priceEtb)}
                      <span className="text-sm font-normal text-slate-500">
                        /{p.billingCycle === 'yearly' ? 'yr' : p.billingCycle === 'hourly' ? 'hr' : 'mo'}
                      </span>
                    </p>
                    <span className="text-xs text-slate-500">+ 15% VAT</span>
                  </div>
                  {p.overagePriceEtb > 0 && (
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">
                      Extra usage: {formatEtb(p.overagePriceEtb)} {p.overageUnit}
                    </p>
                  )}

                  <div className="mt-4 flex items-center gap-2">
                    <button
                      onClick={() => setChoosePkg(p)}
                      className={`flex-1 py-2.5 px-4 rounded-lg text-sm font-semibold ${
                        role === 'customer'
                          ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
                          : 'border border-slate-300 bg-white hover:bg-slate-50 text-slate-900'
                      }`}
                    >
                      Choose
                    </button>
                    {role === 'admin' && (
                      <>
                        <button
                          onClick={() => openEdit(p)}
                          title="Edit package"
                          className="p-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
                          aria-label={`Edit ${p.name}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setDeleteTarget(p)}
                          title="Delete package"
                          className="p-2.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700"
                          aria-label={`Delete ${p.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Place Order Modal */}
      {choosePkg && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl space-y-4">
            <h3 className="text-xl font-semibold text-slate-900">Order {choosePkg.name}</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              This will create a new order at step 1 (<strong>Ordered</strong>). Price:{' '}
              <strong className="tabular-nums">{formatEtb(choosePkg.priceEtb)}</strong> per month before 15% VAT.
            </p>
            {role === 'admin' && customers.length > 0 && (
              <label className="block text-sm">
                <span className="font-medium text-slate-700">Customer</span>
                <select
                  value={chosenCustomerId}
                  onChange={(e) => setChosenCustomerId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 bg-white"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="pt-2 flex justify-end gap-3">
              <button
                onClick={() => setChoosePkg(null)}
                disabled={ordering}
                className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={handleChooseConfirm}
                disabled={ordering}
                className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold disabled:opacity-50"
              >
                {ordering ? 'Placing order...' : 'Confirm order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Package Modal */}
      {showForm && role === 'admin' && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold text-slate-900">
                {editPkg ? `Edit ${editPkg.name}` : 'Add a package'}
              </h2>
              <button type="button" onClick={() => setShowForm(false)} className="p-1 text-slate-500 hover:text-slate-900">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <label className="block">
                <span className="font-medium text-slate-700">Package name</span>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Type</span>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                >
                  <option value="compute">Compute</option>
                  <option value="storage">Storage</option>
                  <option value="connectivity">Connectivity</option>
                  <option value="bundle">Bundle</option>
                </select>
              </label>
              <label className="sm:col-span-2 block">
                <span className="font-medium text-slate-700">Short description</span>
                <textarea
                  required
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">CPU (vCPU)</span>
                <input type="number" min={0} value={form.vcpu} onChange={(e) => setForm({ ...form, vcpu: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums" />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">RAM (GB)</span>
                <input type="number" min={0} value={form.ramGb} onChange={(e) => setForm({ ...form, ramGb: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums" />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Storage (GB)</span>
                <input type="number" min={0} value={form.storageGb} onChange={(e) => setForm({ ...form, storageGb: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums" />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Storage speed (IOPS)</span>
                <input type="number" min={0} value={form.iops} onChange={(e) => setForm({ ...form, iops: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums" />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Network speed (Mbps)</span>
                <input type="number" min={0} value={form.bandwidthMbps} onChange={(e) => setForm({ ...form, bandwidthMbps: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums" />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Data transfer (GB/month)</span>
                <input type="number" min={0} value={form.dataTransferGb} onChange={(e) => setForm({ ...form, dataTransferGb: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums" />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Price (ETB)</span>
                <input type="number" min={0} step="0.01" required value={form.priceEtb} onChange={(e) => setForm({ ...form, priceEtb: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums" />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Billing cycle</span>
                <select value={form.billingCycle} onChange={(e) => setForm({ ...form, billingCycle: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                  <option value="hourly">Hourly</option>
                </select>
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Extra usage price (ETB)</span>
                <input type="number" min={0} step="0.01" value={form.overagePriceEtb} onChange={(e) => setForm({ ...form, overagePriceEtb: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums" />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">Service promise</span>
                <input value={form.slaText} onChange={(e) => setForm({ ...form, slaText: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </label>
            </div>

            <div className="pt-2 flex justify-end gap-3">
              <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold disabled:opacity-50">
                {saving ? 'Saving...' : 'Save package'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        description={`Deleting ${deleteTarget?.name || 'this package'} removes it from the Packages page. If existing orders already use it, it will be safely archived instead of erased.`}
        confirmLabel="Yes, delete package"
        tone="danger"
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
      />
    </div>
  );
};
