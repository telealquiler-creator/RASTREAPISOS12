import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  GitFork,
  History,
  Link2,
  MessageCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  CommissionConditions,
  CrmActivityEvent,
  CrmActivityType,
  CrmPayoutRecord,
  CrmUserRecord,
  CrmUserStatus,
  ListingVerificationRecord,
  PropertyListing,
  USER_PLAN_LABELS,
  USER_ROLE_LABELS,
  UserPlan,
  UserRole,
  VERIFICATION_STATUS_LABELS,
  VerificationStatus,
  VerifiedPack,
  VerifierSession,
} from '../types';
import { VerifiedPacksManager } from './VerifiedPacksManager';
import { CrmLeadsTab } from './CrmLeadsTab';
import {
  computeVerifierStats,
  formatDurationMs,
  formatExactTimestampEs,
  formatStopwatchMs,
  getSessionDurationMs,
} from '../lib/verifications';
import {
  BILLING_MODE_LABELS,
  CRM_ACTIVITY_LABELS,
  CRM_STATUS_LABELS,
  ROLE_RANK,
  buildCommissionLedger,
  buildReferralUrl,
  exportCrmUsersCsv,
  formatDateTimeEs,
  formatEurCrm,
  getAdminPct,
  getAllowedChildRoles,
  getEffectiveConditions,
  getVisibleCrmUsers,
} from '../lib/crm';
import { CrmConditionsModal } from './CrmConditionsModal';
import { CrmCreateUserModal } from './CrmCreateUserModal';
import { CrmUserDrawer } from './CrmUserDrawer';

type CrmTab = 'arbol' | 'listado' | 'comisiones' | 'verificadores' | 'potenciales' | 'historico' | 'referidos';
type SortField = 'lastLoginAt' | 'createdAt' | 'totalPaid' | 'loginCount' | 'displayName';

interface CrmPanelProps {
  currentUserUid: string;
  currentUserEmail: string;
  currentUserRole: UserRole;
  allUsers: CrmUserRecord[];
  activityEvents: CrmActivityEvent[];
  globalConditions: CommissionConditions;
  payoutRecords: Record<string, CrmPayoutRecord>;
  verifierSessions?: VerifierSession[];
  verifications?: Record<string, ListingVerificationRecord>;
  allListings?: PropertyListing[];
  verifiedPacks?: VerifiedPack[];
  adClickTimestamps?: Record<string, string>;
  onRecordAdClick?: (listing: PropertyListing) => string;
  isSyncingCloud?: boolean;
  onRefreshCloud?: () => void;
  onBackToSearch: () => void;
  onOpenVerifierPanel?: () => void;
  onOpenVerificationProof?: (verification: ListingVerificationRecord) => void;
  onSaveVerifiedPack?: (pack: VerifiedPack) => void;
  onDeleteVerifiedPack?: (packId: string) => void;
  onToggleVerifiedPackActive?: (packId: string) => void;
  onSaveGlobalConditions: (
    next: CommissionConditions,
    resetAllOverrides: boolean
  ) => void;
  onSaveUserConditions: (
    userId: string,
    next: CommissionConditions | null
  ) => void;
  onCreateUser: (record: CrmUserRecord) => void;
  onUpdateUser: (
    userId: string,
    patch: Partial<
      Pick<CrmUserRecord, 'role' | 'plan' | 'status' | 'parentId' | 'distributorId'>
    >
  ) => void;
  onDeleteUser: (userId: string) => void;
  onAddNote: (userId: string, text: string, followUpDate?: string) => void;
  onMarkPayoutSettled: (payout: CrmPayoutRecord) => void;
}

export function CrmPanel({
  currentUserUid,
  currentUserEmail,
  currentUserRole,
  allUsers,
  activityEvents,
  globalConditions,
  payoutRecords,
  verifierSessions = [],
  verifications = {},
  allListings = [],
  verifiedPacks = [],
  adClickTimestamps = {},
  onRecordAdClick,
  isSyncingCloud = false,
  onRefreshCloud,
  onBackToSearch,
  onOpenVerifierPanel,
  onOpenVerificationProof,
  onSaveVerifiedPack,
  onDeleteVerifiedPack,
  onToggleVerifiedPackActive,
  onSaveGlobalConditions,
  onSaveUserConditions,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
  onAddNote,
  onMarkPayoutSettled,
}: CrmPanelProps) {
  const isRealAdmin = currentUserRole === 'central';

  // Admin can simulate viewing the CRM as any distributor / house-hunter / affiliate
  const [simulatedViewerId, setSimulatedViewerId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<CrmTab>('arbol');
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [planFilter, setPlanFilter] = useState<'all' | UserPlan>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | CrmUserStatus>('all');
  const [superiorFilter, setSuperiorFilter] = useState<string>('all');
  const [customFilter, setCustomFilter] = useState<'all' | 'custom' | 'global'>('all');
  const [sortBy, setSortBy] = useState<SortField>('lastLoginAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<'all' | CrmActivityType>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(() => new Set([currentUserUid]));
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [conditionsModalState, setConditionsModalState] = useState<{
    open: boolean;
    mode: 'global' | 'user';
    targetUser: CrmUserRecord | null;
  }>({ open: false, mode: 'global', targetUser: null });
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createDefaultParentId, setCreateDefaultParentId] = useState<string | undefined>(undefined);
  const [copiedCode, setCopiedCode] = useState<string>('');
  const [verifierFilterUid, setVerifierFilterUid] = useState<string>('all');
  const [verifStatusFilter, setVerifStatusFilter] = useState<'all' | VerificationStatus>('all');
  const [verifDateFrom, setVerifDateFrom] = useState<string>('');
  const [verifDateTo, setVerifDateTo] = useState<string>('');
  const [refChecklistFilter, setRefChecklistFilter] = useState<'all' | 'pending' | 'done'>('all');
  const [refChecklistQuery, setRefChecklistQuery] = useState<string>('');

  const allUsersById = useMemo(() => {
    const map = new Map<string, CrmUserRecord>();
    for (const u of allUsers) map.set(u.uid, u);
    return map;
  }, [allUsers]);

  const effectiveViewer = useMemo(() => {
    if (isRealAdmin && simulatedViewerId) {
      const target = allUsersById.get(simulatedViewerId);
      if (target) return { uid: target.uid, role: target.role, user: target };
    }
    return {
      uid: currentUserUid,
      role: currentUserRole,
      user: allUsersById.get(currentUserUid) || null,
    };
  }, [isRealAdmin, simulatedViewerId, allUsersById, currentUserUid, currentUserRole]);

  const canManageAll = isRealAdmin && !simulatedViewerId;
  const isVerifierViewer = effectiveViewer.role === 'verificador';
  const effectiveTab: CrmTab = isVerifierViewer ? 'verificadores' : activeTab;
  const allowedChildRoles = getAllowedChildRoles(effectiveViewer.role);

  const visibleUsers = useMemo(
    () => getVisibleCrmUsers(allUsers, effectiveViewer.uid, effectiveViewer.role),
    [allUsers, effectiveViewer.uid, effectiveViewer.role]
  );

  const visibleUserIds = useMemo(
    () => new Set(visibleUsers.map((u) => u.uid)),
    [visibleUsers]
  );

  const selectedUser = useMemo(
    () => (selectedUserId ? allUsersById.get(selectedUserId) || null : null),
    [selectedUserId, allUsersById]
  );

  const ledgerRows = useMemo(
    () =>
      buildCommissionLedger(
        visibleUsers,
        allUsersById,
        globalConditions,
        payoutRecords
      ),
    [visibleUsers, allUsersById, globalConditions, payoutRecords]
  );

  // KPI calculations strictly over visible subtree
  const kpis = useMemo(() => {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const activeRecent = visibleUsers.filter(
      (u) => u.loginCount > 0 && new Date(u.lastLoginAt).getTime() >= sevenDaysAgo
    ).length;
    const clients = visibleUsers.filter((u) => u.role === 'cliente');
    const premiumClients = clients.filter((u) => u.plan === 'premium').length;
    const freemiumClients = clients.filter((u) => u.plan === 'freemium').length;
    const conversionPct =
      clients.length > 0 ? Math.round((premiumClients / clients.length) * 100) : 0;
    const totalRevenue = Number(
      ledgerRows.reduce((acc, r) => acc + r.split.grossAmount, 0).toFixed(2)
    );
    let pendingCommissions = 0;
    let settledCommissions = 0;
    let adminNet = 0;
    let viewerCommission = 0;

    for (const row of ledgerRows) {
      adminNet += row.split.adminEur;
      const allP = [
        row.payouts.distributor,
        row.payouts.houseHunter,
        row.payouts.affiliate,
      ].filter(Boolean) as CrmPayoutRecord[];
      for (const p of allP) {
        if (p.status === 'liquidada') settledCommissions += p.amount;
        else pendingCommissions += p.amount;
        if (p.recipientId === effectiveViewer.uid) {
          viewerCommission += p.amount;
        }
      }
    }

    const totalLogins = visibleUsers.reduce((acc, u) => acc + u.loginCount, 0);
    const totalContacts = visibleUsers.reduce((acc, u) => acc + u.contactedCount, 0);

    return {
      totalUsers: visibleUsers.length,
      activeRecent,
      premiumClients,
      freemiumClients,
      conversionPct,
      totalRevenue,
      pendingCommissions: Number(pendingCommissions.toFixed(2)),
      settledCommissions: Number(settledCommissions.toFixed(2)),
      adminNet: Number(adminNet.toFixed(2)),
      viewerCommission: Number(viewerCommission.toFixed(2)),
      totalLogins,
      totalContacts,
      distributorsCount: visibleUsers.filter((u) => u.role === 'distribuidor').length,
      affiliatesCount: visibleUsers.filter((u) => u.role === 'afiliado').length,
    };
  }, [visibleUsers, ledgerRows, effectiveViewer.uid]);

  // Filtered & sorted list for "Listado de usuarios"
  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = visibleUsers.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (planFilter !== 'all' && u.plan !== planFilter) return false;
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (superiorFilter !== 'all' && u.parentId !== superiorFilter) return false;
      if (customFilter === 'custom' && !u.customConditions) return false;
      if (customFilter === 'global' && u.customConditions) return false;
      if (q) {
        const hay = `${u.displayName} ${u.email} ${u.phone} ${u.preferredProvince} ${u.referralCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'displayName') {
        cmp = a.displayName.localeCompare(b.displayName, 'es');
      } else if (sortBy === 'totalPaid') {
        cmp = a.totalPaid - b.totalPaid;
      } else if (sortBy === 'loginCount') {
        cmp = a.loginCount - b.loginCount;
      } else if (sortBy === 'createdAt') {
        cmp = (a.createdAt || '').localeCompare(b.createdAt || '');
      } else {
        cmp = (a.lastLoginAt || '').localeCompare(b.lastLoginAt || '');
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return list;
  }, [
    visibleUsers,
    searchQuery,
    roleFilter,
    planFilter,
    statusFilter,
    superiorFilter,
    customFilter,
    sortBy,
    sortDir,
  ]);

  const visibleActivity = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return activityEvents.filter((ev) => {
      if (!visibleUserIds.has(ev.userId)) return false;
      if (historyTypeFilter !== 'all' && ev.type !== historyTypeFilter) return false;
      if (q) {
        const hay = `${ev.userName} ${ev.userEmail} ${ev.title} ${ev.details || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activityEvents, visibleUserIds, historyTypeFilter, historySearch]);

  const childrenMap = useMemo(() => {
    const map = new Map<string, CrmUserRecord[]>();
    for (const u of visibleUsers) {
      const parentKey =
        u.parentId && visibleUserIds.has(u.parentId) ? u.parentId : '__root__';
      const arr = map.get(parentKey) || [];
      arr.push(u);
      map.set(parentKey, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => {
        const rankDiff = ROLE_RANK[a.role] - ROLE_RANK[b.role];
        if (rankDiff !== 0) return rankDiff;
        return a.displayName.localeCompare(b.displayName, 'es');
      });
    }
    return map;
  }, [visibleUsers, visibleUserIds]);

  const subtreeStatsMap = useMemo(() => {
    const cache = new Map<string, { descendants: number; revenue: number; premium: number }>();
    const calc = (uid: string, visited: Set<string>) => {
      if (cache.has(uid)) return cache.get(uid)!;
      visited.add(uid);
      const kids = childrenMap.get(uid) || [];
      let descendants = 0;
      let revenue = 0;
      let premium = 0;
      for (const kid of kids) {
        if (visited.has(kid.uid)) continue;
        const kidStats = calc(kid.uid, visited);
        descendants += 1 + kidStats.descendants;
        revenue += kid.totalPaid + kidStats.revenue;
        premium += (kid.role === 'cliente' && kid.plan === 'premium' ? 1 : 0) + kidStats.premium;
      }
      const res = { descendants, revenue: Number(revenue.toFixed(2)), premium };
      cache.set(uid, res);
      return res;
    };
    for (const u of visibleUsers) {
      calc(u.uid, new Set());
    }
    return cache;
  }, [childrenMap, visibleUsers]);

  const toggleSort = (field: SortField) => {
    if (sortBy === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir('desc');
    }
  };

  const toggleExpand = (uid: string) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const expandAll = () => {
    setExpandedNodes(new Set(visibleUsers.map((u) => u.uid)));
  };

  const collapseAll = () => {
    setExpandedNodes(new Set([effectiveViewer.uid]));
  };

  const handleCopyReferral = (code: string) => {
    const url = buildReferralUrl(code);
    void navigator.clipboard?.writeText(url).then(() => {
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(''), 2000);
    });
  };

  const openAddChildModal = (parentUid?: string) => {
    setCreateDefaultParentId(parentUid || effectiveViewer.uid);
    setCreateModalOpen(true);
  };

  const renderTreeNode = (node: CrmUserRecord, depth: number) => {
    const kids = childrenMap.get(node.uid) || [];
    const isExpanded = expandedNodes.has(node.uid) || kids.length === 0 || depth === 0;
    const stats = subtreeStatsMap.get(node.uid) || {
      descendants: 0,
      revenue: 0,
      premium: 0,
    };
    const eff = getEffectiveConditions(node, globalConditions);
    const adminPct = getAdminPct(eff.conditions);
    const pctSummary =
      node.role === 'distribuidor'
        ? `Dist. ${eff.conditions.distributorPct}%`
        : node.role === 'afiliado'
        ? `Afil. ${eff.conditions.affiliatePct}%`
        : node.role === 'central'
        ? `Resto ${adminPct}%`
        : formatEurCrm(eff.conditions.servicePrice);

    const roleAccent =
      node.role === 'central'
        ? 'text-[#06143d]'
        : node.role === 'distribuidor'
        ? 'text-[#1d4ed8]'
        : node.role === 'afiliado'
        ? 'text-[#0b7a4b]'
        : 'text-[#475569]';

    return (
      <div key={node.uid} className={depth > 0 ? 'ml-5 border-l border-[#e2e8f0] pl-3 sm:ml-7 sm:pl-4' : ''}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f1f5f9] py-2.5 transition-colors hover:bg-[#f8fafc] sm:flex-nowrap sm:px-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {kids.length > 0 ? (
              <button
                type="button"
                onClick={() => toggleExpand(node.uid)}
                aria-label={isExpanded ? 'Contraer rama' : 'Expandir rama'}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#64748b] hover:bg-[#e2e8f0] hover:text-[#06143d]"
              >
                {isExpanded ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>
            ) : (
              <span className="h-6 w-6 shrink-0" aria-hidden="true" />
            )}

            <button
              type="button"
              onClick={() => setSelectedUserId(node.uid)}
              className="min-w-0 flex-1 text-left"
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="truncate text-sm font-bold text-[#06143d]">
                  {node.displayName}
                </span>
                <span className={`text-xs font-bold ${roleAccent}`}>
                  {USER_ROLE_LABELS[node.role]}
                </span>
                {node.role === 'cliente' && (
                  <>
                    <span className="text-[#cbd5e1]" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={`text-xs font-bold ${
                        node.plan === 'premium'
                          ? 'text-[#0b7a4b]'
                          : 'text-[#64748b]'
                      }`}
                    >
                      {node.plan === 'premium' ? 'Premium' : 'Freemium'}
                    </span>
                  </>
                )}
                {node.isPendingInvite && (
                  <>
                    <span className="text-[#cbd5e1]" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs font-semibold text-[#b45309]">
                      Alta pendiente de acceso
                    </span>
                  </>
                )}
              </div>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[#64748b] tabular-nums">
                <span className="truncate">{node.email}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {node.loginCount > 0
                    ? `Últ. acceso ${formatDateTimeEs(node.lastLoginAt)}`
                    : 'Sin accesos aún'}
                </span>
                {stats.descendants > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#334155]">
                      {stats.descendants} debajo
                    </span>
                  </>
                )}
              </p>
            </button>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2 pl-8 sm:pl-0">
            <span className="text-right text-xs tabular-nums">
              <strong className="block font-bold text-[#06143d]">
                {formatEurCrm(node.totalPaid + stats.revenue)}
              </strong>
              <span className="text-[11px] text-[#64748b]">
                {pctSummary}
                {eff.isCustom ? ' · pers.' : ''}
              </span>
            </span>

            <button
              type="button"
              onClick={() => setSelectedUserId(node.uid)}
              className="h-8 rounded-lg border border-[#d6dee8] bg-white px-2.5 text-xs font-bold text-[#06143d] hover:bg-[#f4f6f9]"
            >
              Ficha
            </button>

            {canManageAll && (
              <button
                type="button"
                onClick={() =>
                  setConditionsModalState({
                    open: true,
                    mode: 'user',
                    targetUser: node,
                  })
                }
                className="h-8 rounded-lg border border-[#ffd1ca] bg-[#fff5f3] px-2.5 text-xs font-bold text-[#c2410c] hover:bg-[#ffe8e4]"
              >
                Condiciones
              </button>
            )}

            {node.role !== 'cliente' && allowedChildRoles.length > 0 && (
              <button
                type="button"
                onClick={() => openAddChildModal(node.uid)}
                title={`Añadir usuario debajo de ${node.displayName}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#d6dee8] bg-white text-[#06143d] hover:bg-[#f4f6f9]"
              >
                <UserPlus className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {isExpanded && kids.length > 0 && (
          <div>{kids.map((child) => renderTreeNode(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  const rootNodes = childrenMap.get('__root__') || [];
  const simulatableUsers = allUsers.filter((u) => u.role !== 'cliente');
  const superiorOptions = visibleUsers.filter((u) => u.role !== 'cliente');

  return (
    <div className="mx-auto max-w-6xl px-3 py-5 sm:px-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] pb-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBackToSearch}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4f6278] hover:text-[#06143d]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Volver al buscador</span>
          </button>
          {effectiveViewer.role === 'verificador' ? (
            <>
              <h1 className="mt-1 text-xl font-extrabold tracking-tight text-[#06143d] sm:text-2xl">
                CRM Verificador
              </h1>
              <p className="mt-1 text-sm font-bold text-[#0b7a4b]">
                Hola Verificador {effectiveViewer.user?.displayName || currentUserEmail}
              </p>
            </>
          ) : (
            <>
              <h1 className="mt-1 text-xl font-extrabold tracking-tight text-[#06143d] sm:text-2xl">
                CRM y Red Comercial
              </h1>
              <p className="mt-0.5 text-xs text-[#64748b] tabular-nums">
                Acuerdo global vigente:{' '}
                <strong className="text-[#06143d]">
                  {formatEurCrm(globalConditions.servicePrice)} (
                  {BILLING_MODE_LABELS[globalConditions.billingMode]})
                </strong>{' '}
                · Distribuidor {globalConditions.distributorPct}% · Afiliado{' '}
                {globalConditions.affiliatePct}% · Central{' '}
                {getAdminPct(globalConditions)}%
              </p>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isRealAdmin && simulatableUsers.length > 1 && (
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#475569]">
              <Eye className="h-3.5 w-3.5 text-[#0073b7]" />
              <select
                aria-label="Simular vista de usuario"
                value={simulatedViewerId}
                onChange={(e) => {
                  setSimulatedViewerId(e.target.value);
                  setSelectedUserId(null);
                }}
                className="h-9 rounded-lg border border-[#d6dee8] bg-white px-2.5 text-xs font-bold text-[#06143d]"
              >
                <option value="">Vista Admin (toda la red)</option>
                {simulatableUsers
                  .filter((u) => u.uid !== currentUserUid)
                  .map((u) => (
                    <option key={u.uid} value={u.uid}>
                      Ver como: {u.displayName} ({USER_ROLE_LABELS[u.role]})
                    </option>
                  ))}
              </select>
            </label>
          )}

          {effectiveViewer.role !== 'verificador' && (
            <>
              {onRefreshCloud && (
                <button
                  type="button"
                  onClick={onRefreshCloud}
                  disabled={isSyncingCloud}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#d6dee8] bg-white px-3 text-xs font-bold text-[#06143d] hover:bg-[#f4f6f9] disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isSyncingCloud ? 'animate-spin' : ''}`}
                  />
                  <span>Actualizar</span>
                </button>
              )}

              {canManageAll && (
                <button
                  type="button"
                  onClick={() =>
                    setConditionsModalState({
                      open: true,
                      mode: 'global',
                      targetUser: null,
                    })
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#06143d] bg-white px-3.5 text-xs font-extrabold text-[#06143d] hover:bg-[#f4f6f9]"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Condiciones globales</span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  exportCrmUsersCsv(filteredUsers, allUsersById, globalConditions)
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#d6dee8] bg-white px-3 text-xs font-bold text-[#06143d] hover:bg-[#f4f6f9]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>CSV</span>
              </button>

              {allowedChildRoles.length > 0 && (
                <button
                  type="button"
                  onClick={() => openAddChildModal(effectiveViewer.uid)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#ff4d36] px-4 text-xs font-extrabold text-white hover:bg-[#e63e28]"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Nuevo usuario</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {simulatedViewerId && effectiveViewer.user && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#bae6fd] bg-[#f0f9ff] px-4 py-2.5 text-xs text-[#0c4a6e]">
          <span>
            Estás simulando la vista restringida de{' '}
            <strong>{effectiveViewer.user.displayName}</strong> (
            {USER_ROLE_LABELS[effectiveViewer.user.role]}): solo se muestra su
            propia rama de la red.
          </span>
          <button
            type="button"
            onClick={() => setSimulatedViewerId('')}
            className="font-extrabold text-[#0369a1] hover:underline"
          >
            Volver a vista Admin
          </button>
        </div>
      )}

      {/* KPI Strip (hidden for verificador role) */}
      {effectiveViewer.role !== 'verificador' && (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border border-[#e2e8f0] bg-white px-3.5 py-3">
            <p className="text-[11px] font-semibold text-[#64748b]">
              Usuarios visibles
            </p>
            <p className="mt-1 text-xl font-extrabold text-[#06143d] tabular-nums">
              {kpis.totalUsers}
            </p>
            <p className="mt-0.5 text-[11px] text-[#64748b] tabular-nums">
              {kpis.distributorsCount} dist. · {kpis.affiliatesCount} afil.
            </p>
          </div>

          <div className="rounded-lg border border-[#e2e8f0] bg-white px-3.5 py-3">
            <p className="text-[11px] font-semibold text-[#64748b]">
              Clientes (Conv.)
            </p>
            <p className="mt-1 text-xl font-extrabold text-[#06143d] tabular-nums">
              {kpis.premiumClients}
              <span className="text-sm font-semibold text-[#64748b]">
                {' '}
                / {kpis.premiumClients + kpis.freemiumClients}
              </span>
            </p>
            <p className="mt-0.5 text-[11px] text-[#0b7a4b] font-semibold tabular-nums">
              {kpis.conversionPct}% Premium · {kpis.freemiumClients} Freemium
            </p>
          </div>

          <div className="rounded-lg border border-[#e2e8f0] bg-white px-3.5 py-3">
            <p className="text-[11px] font-semibold text-[#64748b]">
              Ingresos cobrados
            </p>
            <p className="mt-1 text-xl font-extrabold text-[#06143d] tabular-nums">
              {formatEurCrm(kpis.totalRevenue)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#64748b] tabular-nums">
              {ledgerRows.length} facturas pagadas
            </p>
          </div>

          <div className="rounded-lg border border-[#e2e8f0] bg-white px-3.5 py-3">
            <p className="text-[11px] font-semibold text-[#64748b]">
              Comisiones pend.
            </p>
            <p className="mt-1 text-xl font-extrabold text-[#b45309] tabular-nums">
              {formatEurCrm(kpis.pendingCommissions)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#64748b] tabular-nums">
              Liquidadas: {formatEurCrm(kpis.settledCommissions)}
            </p>
          </div>

          <div className="rounded-lg border border-[#e2e8f0] bg-white px-3.5 py-3">
            <p className="text-[11px] font-semibold text-[#64748b]">
              {effectiveViewer.role === 'central'
                ? 'Neto Central'
                : 'Tus comisiones'}
            </p>
            <p className="mt-1 text-xl font-extrabold text-[#0b7a4b] tabular-nums">
              {formatEurCrm(
                effectiveViewer.role === 'central'
                  ? kpis.adminNet
                  : kpis.viewerCommission
              )}
            </p>
            <p className="mt-0.5 text-[11px] text-[#64748b]">
              Según acuerdos vigentes
            </p>
          </div>

          <div className="rounded-lg border border-[#e2e8f0] bg-white px-3.5 py-3">
            <p className="text-[11px] font-semibold text-[#64748b]">
              Actividad y visitas
            </p>
            <p className="mt-1 text-xl font-extrabold text-[#06143d] tabular-nums">
              {kpis.totalLogins}
            </p>
            <p className="mt-0.5 text-[11px] text-[#64748b] tabular-nums">
              {kpis.activeRecent} activos 7d · {kpis.totalContacts} cont.
            </p>
          </div>
        </div>
      )}

      {/* Tabs (hidden for verificador role) */}
      {!isVerifierViewer && (
        <div
          className="mt-5 flex flex-wrap items-center gap-1 rounded-lg bg-[#e9edf3] p-1"
          role="tablist"
          aria-label="Secciones del CRM"
        >
          {(
            [
              { id: 'arbol', label: 'Árbol jerárquico', icon: GitFork },
              { id: 'listado', label: 'Listado de usuarios', icon: Users },
              { id: 'comisiones', label: 'Comisiones', icon: Wallet },
              { id: 'verificadores', label: 'Verificadores', icon: ShieldCheck },
              { id: 'potenciales', label: 'Potenciales', icon: MessageCircle },
              { id: 'historico', label: 'Histórico', icon: History },
              { id: 'referidos', label: 'Enlaces referido', icon: Link2 },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              role="tab"
              aria-selected={effectiveTab === id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 text-xs font-bold transition-colors ${
                effectiveTab === id
                  ? 'bg-white text-[#06143d] shadow-sm'
                  : 'text-[#4f6278] hover:text-[#06143d]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Tab Content */}
      <div className="mt-4 rounded-xl border border-[#e2e8f0] bg-white">
        {/* ── TAB 1: Hierarchy Tree ── */}
        {effectiveTab === 'arbol' && (
          <div className="p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] pb-3">
              <div>
                <h2 className="text-sm font-extrabold text-[#06143d]">
                  Estructura de tu red: Admin → Distribuidor → Afiliado → Cliente
                </h2>
                <p className="mt-0.5 text-xs text-[#64748b]">
                  Pulsa en cualquier usuario para abrir su ficha completa,
                  historial de entradas, notas o configurar sus condiciones.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={expandAll}
                  className="font-bold text-[#1d4ed8] hover:underline"
                >
                  Expandir todo
                </button>
                <span className="text-[#cbd5e1]">·</span>
                <button
                  type="button"
                  onClick={collapseAll}
                  className="font-bold text-[#64748b] hover:underline"
                >
                  Contraer
                </button>
              </div>
            </div>

            {rootNodes.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm font-semibold text-[#475569]">
                  No hay usuarios todavía en esta rama.
                </p>
                {allowedChildRoles.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openAddChildModal(effectiveViewer.uid)}
                    className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#ff4d36] px-4 text-xs font-extrabold text-white hover:bg-[#e63e28]"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>Dar de alta el primero</span>
                  </button>
                )}
              </div>
            ) : (
              <div>{rootNodes.map((n) => renderTreeNode(n, 0))}</div>
            )}
          </div>
        )}

        {/* ── TAB 2: Users Data Table ── */}
        {effectiveTab === 'listado' && (
          <div>
            {/* Filters bar */}
            <div className="grid gap-2 border-b border-[#e2e8f0] p-4 sm:grid-cols-2 lg:grid-cols-6">
              <div className="relative lg:col-span-2">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#94a3b8]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar nombre, email, teléfono o código..."
                  className="h-9 w-full rounded-lg border border-[#d6dee8] pl-9 pr-3 text-xs text-[#06143d] focus:border-[#06143d] focus:outline-none"
                />
              </div>

              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
                className="h-9 rounded-lg border border-[#d6dee8] bg-white px-2.5 text-xs font-semibold text-[#06143d]"
              >
                <option value="all">Todos los tipos</option>
                <option value="central">Central (Admin)</option>
                <option value="distribuidor">Distribuidor</option>
                <option value="afiliado">Afiliado</option>
                <option value="verificador">Verificador</option>
                <option value="cliente">Cliente</option>
              </select>

              <select
                value={planFilter}
                onChange={(e) => setPlanFilter(e.target.value as 'all' | UserPlan)}
                className="h-9 rounded-lg border border-[#d6dee8] bg-white px-2.5 text-xs font-semibold text-[#06143d]"
              >
                <option value="all">Todos los planes</option>
                <option value="freemium">Freemium</option>
                <option value="premium">Premium</option>
              </select>

              <select
                value={superiorFilter}
                onChange={(e) => setSuperiorFilter(e.target.value)}
                className="h-9 rounded-lg border border-[#d6dee8] bg-white px-2.5 text-xs font-semibold text-[#06143d]"
              >
                <option value="all">Todos los superiores</option>
                {superiorOptions.map((s) => (
                  <option key={s.uid} value={s.uid}>
                    Bajo: {s.displayName} ({USER_ROLE_LABELS[s.role]})
                  </option>
                ))}
              </select>

              <div className="flex gap-1.5">
                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as 'all' | CrmUserStatus)
                  }
                  className="h-9 min-w-0 flex-1 rounded-lg border border-[#d6dee8] bg-white px-2 text-xs font-semibold text-[#06143d]"
                >
                  <option value="all">Estado</option>
                  <option value="activo">Activo</option>
                  <option value="inactivo">Inactivo</option>
                  <option value="suspendido">Suspendido</option>
                </select>
                <select
                  value={customFilter}
                  onChange={(e) =>
                    setCustomFilter(e.target.value as 'all' | 'custom' | 'global')
                  }
                  className="h-9 min-w-0 flex-1 rounded-lg border border-[#d6dee8] bg-white px-2 text-xs font-semibold text-[#06143d]"
                >
                  <option value="all">Acuerdo</option>
                  <option value="custom">Pers.</option>
                  <option value="global">Global</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-bold text-[#475569]">
                    <th className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleSort('displayName')}
                        className="inline-flex items-center gap-1 hover:text-[#06143d]"
                      >
                        Usuario <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-2.5">Tipo / Superior</th>
                    <th className="px-3 py-2.5">Plan / Estado</th>
                    <th className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleSort('createdAt')}
                        className="inline-flex items-center gap-1 hover:text-[#06143d]"
                      >
                        Registro <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleSort('lastLoginAt')}
                        className="inline-flex items-center gap-1 hover:text-[#06143d]"
                      >
                        Último acceso <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('loginCount')}
                        className="inline-flex items-center gap-1 hover:text-[#06143d]"
                      >
                        Visitas <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('totalPaid')}
                        className="inline-flex items-center gap-1 hover:text-[#06143d]"
                      >
                        Pagado <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-2.5">Condiciones</th>
                    <th className="px-4 py-2.5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f5f9]">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="px-4 py-10 text-center text-sm text-[#64748b]"
                      >
                        Ningún usuario coincide con los filtros actuales.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u) => {
                      const parent = u.parentId
                        ? allUsersById.get(u.parentId)
                        : undefined;
                      const eff = getEffectiveConditions(u, globalConditions);
                      return (
                        <tr
                          key={u.uid}
                          className="transition-colors hover:bg-[#f8fafc]"
                        >
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => setSelectedUserId(u.uid)}
                              className="text-left"
                            >
                              <p className="font-bold text-[#06143d] hover:text-[#ff4d36]">
                                {u.displayName}
                              </p>
                              <p className="text-[11px] text-[#64748b]">
                                {u.email}
                                {u.phone ? ` · ${u.phone}` : ''}
                              </p>
                            </button>
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-semibold text-[#06143d]">
                              {USER_ROLE_LABELS[u.role]}
                            </p>
                            <p className="text-[11px] text-[#64748b]">
                              {parent
                                ? `Bajo ${parent.displayName}`
                                : u.role === 'central'
                                ? 'Nivel superior'
                                : 'Directo Admin'}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <p
                              className={`font-bold ${
                                u.plan === 'premium'
                                  ? 'text-[#0b7a4b]'
                                  : 'text-[#475569]'
                              }`}
                            >
                              {USER_PLAN_LABELS[u.plan]}
                            </p>
                            <p className="text-[11px] text-[#64748b]">
                              {CRM_STATUS_LABELS[u.status]}
                            </p>
                          </td>
                          <td className="px-3 py-3 text-[#475569] tabular-nums">
                            {formatDateTimeEs(u.createdAt)}
                          </td>
                          <td className="px-3 py-3 text-[#475569] tabular-nums">
                            {u.loginCount > 0
                              ? formatDateTimeEs(u.lastLoginAt)
                              : 'Pendiente'}
                          </td>
                          <td className="px-3 py-3 text-right font-semibold text-[#06143d] tabular-nums">
                            {u.loginCount}
                          </td>
                          <td className="px-3 py-3 text-right font-extrabold text-[#06143d] tabular-nums">
                            {formatEurCrm(u.totalPaid)}
                          </td>
                          <td className="px-3 py-3 text-[11px] tabular-nums">
                            <p className="font-semibold text-[#06143d]">
                              {formatEurCrm(eff.conditions.servicePrice)} · D:
                              {eff.conditions.distributorPct}% / A:
                              {eff.conditions.affiliatePct}%
                            </p>
                            <p
                              className={
                                eff.isCustom
                                  ? 'font-bold text-[#c2410c]'
                                  : 'text-[#64748b]'
                              }
                            >
                              {eff.isCustom ? 'Personalizada' : 'Global'}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedUserId(u.uid)}
                                className="h-7 rounded border border-[#d6dee8] bg-white px-2.5 text-[11px] font-bold text-[#06143d] hover:bg-[#f4f6f9]"
                              >
                                Ficha
                              </button>
                              {canManageAll && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConditionsModalState({
                                      open: true,
                                      mode: 'user',
                                      targetUser: u,
                                    })
                                  }
                                  className="h-7 rounded border border-[#ffd1ca] bg-[#fff5f3] px-2.5 text-[11px] font-bold text-[#c2410c] hover:bg-[#ffe8e4]"
                                >
                                  Condiciones
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── TAB 3: Commissions & Payout Ledger ── */}
        {effectiveTab === 'comisiones' && (
          <div className="p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] pb-3">
              <div>
                <h2 className="text-sm font-extrabold text-[#06143d]">
                  Desglose de comisiones y liquidaciones
                </h2>
                <p className="mt-0.5 text-xs text-[#64748b]">
                  Calculado automáticamente sobre cada factura pagada usando las
                  condiciones personalizadas o globales vigentes en esa rama.
                </p>
              </div>
              {canManageAll && (
                <button
                  type="button"
                  onClick={() =>
                    setConditionsModalState({
                      open: true,
                      mode: 'global',
                      targetUser: null,
                    })
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#d6dee8] bg-white px-3 text-xs font-bold text-[#06143d] hover:bg-[#f4f6f9]"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Editar reparto global</span>
                </button>
              )}
            </div>

            {ledgerRows.length === 0 ? (
              <p className="py-10 text-center text-sm text-[#64748b]">
                Todavía no hay facturas pagadas por usuarios de tu red para
                generar comisiones.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-bold text-[#475569]">
                      <th className="px-3 py-2.5">Factura / Fecha</th>
                      <th className="px-3 py-2.5">Cliente</th>
                      <th className="px-3 py-2.5 text-right">Cobrado</th>
                      <th className="px-3 py-2.5">Distribuidor</th>
                      <th className="px-3 py-2.5">Afiliado</th>
                      <th className="px-3 py-2.5 text-right">Central (resto)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f1f5f9]">
                    {ledgerRows.map((row) => (
                      <tr key={row.invoiceKey}>
                        <td className="px-3 py-3 tabular-nums">
                          <p className="font-bold text-[#06143d]">
                            {row.invoiceNumber}
                          </p>
                          <p className="text-[11px] text-[#64748b]">
                            {formatDateTimeEs(row.date)}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <p className="font-bold text-[#06143d]">
                            {row.client.displayName}
                          </p>
                          <p className="text-[11px] text-[#64748b]">
                            {row.concept}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right font-extrabold text-[#06143d] tabular-nums">
                          {formatEurCrm(row.split.grossAmount)}
                        </td>
                        <td className="px-3 py-3 tabular-nums">
                          {row.split.distributorUser ? (
                            <div>
                              <p className="font-semibold text-[#1d4ed8]">
                                {row.split.distributorUser.displayName} ·{' '}
                                {row.split.distributorPct}% (
                                {formatEurCrm(row.split.distributorEur)})
                              </p>
                              {row.payouts.distributor && (
                                <div className="mt-1 flex items-center gap-2 text-[11px]">
                                  <span
                                    className={
                                      row.payouts.distributor.status === 'liquidada'
                                        ? 'font-bold text-[#0b7a4b]'
                                        : 'font-bold text-[#b45309]'
                                    }
                                  >
                                    {row.payouts.distributor.status === 'liquidada'
                                      ? 'Liquidada'
                                      : 'Pendiente'}
                                  </span>
                                  {canManageAll &&
                                    row.payouts.distributor.status === 'pendiente' && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onMarkPayoutSettled(
                                            row.payouts.distributor!
                                          )
                                        }
                                        className="font-bold text-[#06143d] underline hover:text-[#ff4d36]"
                                      >
                                        Marcar liquidada
                                      </button>
                                    )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-[#94a3b8]">Sin distribuidor</span>
                          )}
                        </td>
                        <td className="px-3 py-3 tabular-nums">
                          {row.split.affiliateUser ? (
                            <div>
                              <p className="font-semibold text-[#0b7a4b]">
                                {row.split.affiliateUser.displayName} ·{' '}
                                {row.split.affiliatePct}% (
                                {formatEurCrm(row.split.affiliateEur)})
                              </p>
                              {row.payouts.affiliate && (
                                <div className="mt-1 flex items-center gap-2 text-[11px]">
                                  <span
                                    className={
                                      row.payouts.affiliate.status === 'liquidada'
                                        ? 'font-bold text-[#0b7a4b]'
                                        : 'font-bold text-[#b45309]'
                                    }
                                  >
                                    {row.payouts.affiliate.status === 'liquidada'
                                      ? 'Liquidada'
                                      : 'Pendiente'}
                                  </span>
                                  {canManageAll &&
                                    row.payouts.affiliate.status === 'pendiente' && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onMarkPayoutSettled(
                                            row.payouts.affiliate!
                                          )
                                        }
                                        className="font-bold text-[#06143d] underline hover:text-[#ff4d36]"
                                      >
                                        Marcar liquidada
                                      </button>
                                    )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-[#94a3b8]">Sin afiliado</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          <p className="font-extrabold text-[#06143d]">
                            {formatEurCrm(row.split.adminEur)}
                          </p>
                          <p className="text-[11px] text-[#64748b]">
                            {row.split.adminPct}%
                          </p>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ── TAB 3B: Verifiers Audit, Shifts & Proof Gallery ── */}
        {effectiveTab === 'verificadores' && (() => {
          const toLocalDateKey = (iso?: string): string => {
            if (!iso) return '';
            const d = new Date(iso);
            if (Number.isNaN(d.getTime())) return '';
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${day}`;
          };
          const matchesDateRange = (iso?: string): boolean => {
            if (!verifDateFrom && !verifDateTo) return true;
            const key = toLocalDateKey(iso);
            if (!key) return false;
            if (verifDateFrom && key < verifDateFrom) return false;
            if (verifDateTo && key > verifDateTo) return false;
            return true;
          };
          const todayKey = toLocalDateKey(new Date().toISOString());
          const sevenDaysAgoDate = new Date();
          sevenDaysAgoDate.setDate(sevenDaysAgoDate.getDate() - 6);
          const sevenDaysAgoKey = toLocalDateKey(sevenDaysAgoDate.toISOString());

          const scopedVerifsAllDates = Object.values(verifications)
            .filter((v) => !isVerifierViewer || v.verifierUid === effectiveViewer.uid)
            .sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt));
          const allVerifs = scopedVerifsAllDates.filter((v) =>
            matchesDateRange(v.verifiedAt)
          );

          const scopedSessionsAllDates = isVerifierViewer
            ? verifierSessions.filter((s) => s.verifierUid === effectiveViewer.uid)
            : verifierSessions;
          const scopedSessions = scopedSessionsAllDates.filter((s) =>
            matchesDateRange(s.startedAt)
          );

          const verifierUsers = visibleUsers.filter((u) => {
            if (isVerifierViewer) return u.uid === effectiveViewer.uid;
            return (
              u.role === 'verificador' ||
              scopedSessionsAllDates.some((s) => s.verifierUid === u.uid) ||
              scopedVerifsAllDates.some((v) => v.verifierUid === u.uid)
            );
          });

          const activeShifts = scopedSessions.filter((s) => s.status === 'activa');
          const totalProofs = allVerifs.reduce((acc, v) => acc + (v.proofCount || 0), 0);
          const publishedCount = allVerifs.filter((v) => v.status === 'publicado').length;

          const verifByListingId = new Map<string, ListingVerificationRecord>();
          for (const v of allVerifs) {
            if (!verifByListingId.has(v.listingId)) {
              verifByListingId.set(v.listingId, v);
            }
          }

          const openedIdsSet = new Set<string>();
          for (const s of scopedSessions) {
            for (const lid of s.openedListingIds || []) openedIdsSet.add(lid);
          }
          for (const v of allVerifs) {
            if (v.clickedAdAt) openedIdsSet.add(v.listingId);
          }
          for (const [lid, ts] of Object.entries(adClickTimestamps)) {
            if (matchesDateRange(ts)) openedIdsSet.add(lid);
          }

          const doneReviewCount = allListings.filter((l) =>
            verifByListingId.has(l.id)
          ).length;
          const pendingReviewCount = Math.max(0, allListings.length - doneReviewCount);

          const refQueryNorm = refChecklistQuery.trim().toLowerCase();
          const refRows = allListings
            .map((listing) => {
              const verif = verifByListingId.get(listing.id) || null;
              const clickedAt =
                verif?.clickedAdAt ||
                (matchesDateRange(adClickTimestamps[listing.id])
                  ? adClickTimestamps[listing.id]
                  : '');
              const isOpened = Boolean(clickedAt) || openedIdsSet.has(listing.id);
              const isDone = Boolean(verif);
              return { listing, verif, clickedAt, isOpened, isDone };
            })
            .filter(({ listing, isDone }) => {
              if (refChecklistFilter === 'pending' && isDone) return false;
              if (refChecklistFilter === 'done' && !isDone) return false;
              if (refQueryNorm) {
                const ref = (listing.rastreaReference || listing.id || '').toLowerCase();
                const portal = (listing.portal || '').toLowerCase();
                const location = `${listing.city || ''} ${listing.street || ''} ${listing.province || ''}`.toLowerCase();
                if (!ref.includes(refQueryNorm) && !portal.includes(refQueryNorm) && !location.includes(refQueryNorm)) {
                  return false;
                }
              }
              return true;
            });

          const renderCheckBadge = (
            val: boolean | undefined,
            hasRecord: boolean,
            extra?: string
          ) => {
            if (!hasRecord || typeof val !== 'boolean') {
              return <span className="font-semibold text-[#b45309]">Pend.</span>;
            }
            if (val) {
              return (
                <span className="font-bold text-[#0b7a4b]">
                  Sí{extra ? ` ${extra}` : ''}
                </span>
              );
            }
            return (
              <span className="font-bold text-[#b91c1c]">
                No{extra ? ` ${extra}` : ''}
              </span>
            );
          };

          const filteredVerifs = allVerifs.filter((v) => {
            if (!isVerifierViewer && verifierFilterUid !== 'all' && v.verifierUid !== verifierFilterUid) return false;
            if (verifStatusFilter !== 'all' && v.status !== verifStatusFilter) return false;
            return true;
          });
          const sortedSessions = scopedSessions
            .slice()
            .filter((s) => isVerifierViewer || verifierFilterUid === 'all' || s.verifierUid === verifierFilterUid)
            .sort((a, b) => b.startedAt.localeCompare(a.startedAt));

          return (
            <div className="space-y-6 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] pb-3">
                <div>
                  <h2 className="text-sm font-extrabold text-[#06143d]">
                    {isVerifierViewer
                      ? 'Mis verificaciones, jornadas y pruebas'
                      : 'Control de verificadores, jornadas y pruebas'}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#64748b]">
                    {isVerifierViewer
                      ? 'Filtra por día trabajado, consulta cuántos anuncios tienes para revisar y abre cada anuncio para verificarlo por nº de referencia.'
                      : 'Supervisa cuándo entra y sale cada verificador, filtra por fecha, cuándo pulsa entrar al anuncio y revisa los pantallazos de prueba.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onOpenVerifierPanel && (
                    <button
                      type="button"
                      onClick={onOpenVerifierPanel}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0b7a4b] px-3 text-xs font-extrabold text-white hover:bg-[#09623d]"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>
                        {isVerifierViewer
                          ? 'Ir al listado de anuncios y verificar'
                          : 'Abrir Panel Verificador'}
                      </span>
                    </button>
                  )}
                  {!isVerifierViewer && allowedChildRoles.includes('verificador') && (
                    <button
                      type="button"
                      onClick={() => openAddChildModal(effectiveViewer.uid)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#d6dee8] bg-white px-3 text-xs font-bold text-[#06143d] hover:bg-[#f4f6f9]"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Alta usuario</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Date Range Filter (Desde / Hasta) */}
              <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#06143d]">
                  <Calendar className="h-3.5 w-3.5 text-[#0073b7]" />
                  <span>Filtrar por fecha trabajada:</span>
                </div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[#475569]">
                  <span>Desde</span>
                  <input
                    type="date"
                    value={verifDateFrom}
                    onChange={(e) => setVerifDateFrom(e.target.value)}
                    className="h-8 rounded-lg border border-[#d6dee8] bg-white px-2 text-xs font-semibold text-[#06143d]"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[#475569]">
                  <span>Hasta</span>
                  <input
                    type="date"
                    value={verifDateTo}
                    onChange={(e) => setVerifDateTo(e.target.value)}
                    className="h-8 rounded-lg border border-[#d6dee8] bg-white px-2 text-xs font-semibold text-[#06143d]"
                  />
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setVerifDateFrom(todayKey);
                      setVerifDateTo(todayKey);
                    }}
                    className={`h-8 rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                      verifDateFrom === todayKey && verifDateTo === todayKey
                        ? 'border-[#06143d] bg-[#06143d] text-white'
                        : 'border-[#d6dee8] bg-white text-[#06143d] hover:bg-[#f4f6f9]'
                    }`}
                  >
                    Hoy
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVerifDateFrom(sevenDaysAgoKey);
                      setVerifDateTo(todayKey);
                    }}
                    className={`h-8 rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                      verifDateFrom === sevenDaysAgoKey && verifDateTo === todayKey
                        ? 'border-[#06143d] bg-[#06143d] text-white'
                        : 'border-[#d6dee8] bg-white text-[#06143d] hover:bg-[#f4f6f9]'
                    }`}
                  >
                    Últ. 7 días
                  </button>
                  {(verifDateFrom || verifDateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setVerifDateFrom('');
                        setVerifDateTo('');
                      }}
                      className="h-8 rounded-lg border border-[#ffd1ca] bg-[#fff5f3] px-2.5 text-xs font-bold text-[#c2410c] hover:bg-[#ffe8e4]"
                    >
                      Limpiar fechas
                    </button>
                  )}
                </div>
              </div>

              {/* Verifier KPIs */}
              <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${isVerifierViewer ? 'lg:grid-cols-6' : 'lg:grid-cols-7'}`}>
                {!isVerifierViewer && (
                  <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
                    <p className="text-[11px] font-semibold text-[#64748b]">Verificadores</p>
                    <p className="mt-0.5 text-lg font-extrabold text-[#06143d] tabular-nums">
                      {verifierUsers.length}
                    </p>
                  </div>
                )}
                <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold text-[#64748b]">Anuncios para revisar</p>
                  <p className="mt-0.5 text-lg font-extrabold text-[#06143d] tabular-nums">
                    {allListings.length}
                  </p>
                  <p className="mt-0.5 text-[10px] font-semibold text-[#b45309] tabular-nums">
                    {pendingReviewCount} pend. · {doneReviewCount} hechos
                  </p>
                </div>
                <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold text-[#64748b]">Abiertos (Ver fotos)</p>
                  <p className="mt-0.5 text-lg font-extrabold text-[#0369a1] tabular-nums">
                    {openedIdsSet.size}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[#64748b]">
                    Anuncios originales
                  </p>
                </div>
                <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold text-[#64748b]">Jornadas activas</p>
                  <p className="mt-0.5 text-lg font-extrabold text-[#0b7a4b] tabular-nums">
                    {activeShifts.length}
                  </p>
                </div>
                <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold text-[#64748b]">Total verificados</p>
                  <p className="mt-0.5 text-lg font-extrabold text-[#06143d] tabular-nums">
                    {allVerifs.length}
                  </p>
                </div>
                <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold text-[#64748b]">Activos confirm.</p>
                  <p className="mt-0.5 text-lg font-extrabold text-[#0b7a4b] tabular-nums">
                    {publishedCount}
                  </p>
                </div>
                <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold text-[#64748b]">Capturas prueba</p>
                  <p className="mt-0.5 text-lg font-extrabold text-[#0073b7] tabular-nums">
                    {totalProofs}
                  </p>
                </div>
              </div>

              {/* Per-reference checklist tracker */}
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold text-[#06143d]">
                      Control por nº de referencia ({allListings.length} para revisar · {doneReviewCount} hechos · {pendingReviewCount} pendientes)
                    </h3>
                    <p className="text-[11px] text-[#64748b]">
                      Pulsa «Ver fotos» para abrir el anuncio original y revisa cada paso de la lista de verificación.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-[#94a3b8]" />
                      <input
                        type="text"
                        value={refChecklistQuery}
                        onChange={(e) => setRefChecklistQuery(e.target.value)}
                        placeholder="Buscar nº ref. o portal..."
                        className="h-8 w-44 rounded-lg border border-[#d6dee8] bg-white pl-8 pr-2.5 text-xs text-[#06143d]"
                      />
                    </div>
                    <select
                      value={refChecklistFilter}
                      onChange={(e) =>
                        setRefChecklistFilter(e.target.value as 'all' | 'pending' | 'done')
                      }
                      className="h-8 rounded-lg border border-[#d6dee8] bg-white px-2.5 text-xs font-semibold text-[#06143d]"
                    >
                      <option value="all">Todos ({allListings.length})</option>
                      <option value="pending">Pendientes ({pendingReviewCount})</option>
                      <option value="done">Hechos ({doneReviewCount})</option>
                    </select>
                  </div>
                </div>

                {refRows.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#cbd5e1] p-4 text-center text-xs text-[#64748b]">
                    No hay anuncios que coincidan con el filtro seleccionado.
                  </p>
                ) : (
                  <div className="max-h-[420px] overflow-auto rounded-lg border border-[#e2e8f0]">
                    <table className="w-full min-w-[980px] border-collapse text-left text-[11px]">
                      <thead className="sticky top-0 z-10">
                        <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] font-bold text-[#475569]">
                          <th className="px-3 py-2">Nº Ref. / Portal</th>
                          <th className="px-2.5 py-2">Ver fotos</th>
                          <th className="px-2 py-2 text-center">¿Existe?</th>
                          <th className="px-2 py-2 text-center">¿Fotos?</th>
                          <th className="px-2 py-2 text-center">¿Tel. =?</th>
                          <th className="px-2 py-2 text-center">¿Nombre =?</th>
                          <th className="px-2 py-2 text-center">¿Precio =?</th>
                          <th className="px-2 py-2 text-center">Plantilla</th>
                          <th className="px-2 py-2 text-center">Tiempo</th>
                          <th className="px-2 py-2 text-center">Estado</th>
                          <th className="px-3 py-2 text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f1f5f9]">
                        {refRows.slice(0, 100).map(({ listing, verif, isOpened, isDone }) => {
                          const refLabel = listing.rastreaReference || listing.id;
                          const priceExtra =
                            verif && verif.priceMatchesListing === false && typeof verif.newPriceSeen === 'number'
                              ? `(${verif.newPriceSeen}€)`
                              : undefined;
                          const photosExtra =
                            verif && verif.hasPhotos === true && typeof verif.photosCount === 'number' && verif.photosCount > 0
                              ? `(${verif.photosCount})`
                              : undefined;
                          return (
                            <tr key={listing.id} className="hover:bg-[#f8fafc]">
                              <td className="px-3 py-2">
                                <p className="font-mono font-bold text-[#06143d]">{refLabel}</p>
                                <p className="text-[10px] text-[#64748b] tabular-nums">
                                  {listing.portal || 'Portal'} · {listing.price} €/mes
                                </p>
                              </td>
                              <td className="px-2.5 py-2">
                                <div className="flex flex-col items-start gap-1">
                                  {listing.listingUrl ? (
                                    <a
                                      href={listing.listingUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={() => onRecordAdClick?.(listing)}
                                      className="inline-flex h-6 items-center gap-1 rounded border border-[#bae6fd] bg-[#f0f9ff] px-2 text-[10px] font-bold text-[#0369a1] hover:bg-[#e0f2fe]"
                                    >
                                      <ExternalLink className="h-3 w-3" />
                                      <span>Ver fotos</span>
                                    </a>
                                  ) : (
                                    <span className="text-[10px] text-[#94a3b8]">Sin enlace</span>
                                  )}
                                  <span className={`text-[10px] font-semibold ${isOpened ? 'text-[#0b7a4b]' : 'text-[#b45309]'}`}>
                                    {isOpened ? 'Abierto' : 'Pendiente'}
                                  </span>
                                </div>
                              </td>
                              <td className="px-2 py-2 text-center">
                                {renderCheckBadge(verif?.adExists, isDone)}
                              </td>
                              <td className="px-2 py-2 text-center">
                                {renderCheckBadge(verif?.hasPhotos, isDone, photosExtra)}
                              </td>
                              <td className="px-2 py-2 text-center">
                                {renderCheckBadge(verif?.phoneMatchesListing, isDone)}
                              </td>
                              <td className="px-2 py-2 text-center">
                                {renderCheckBadge(verif?.advertiserNameMatchesListing, isDone)}
                              </td>
                              <td className="px-2 py-2 text-center tabular-nums">
                                {renderCheckBadge(verif?.priceMatchesListing, isDone, priceExtra)}
                              </td>
                              <td className="px-2 py-2 text-center">
                                {renderCheckBadge(verif?.templateSent, isDone)}
                              </td>
                              <td className="px-2 py-2 text-center font-mono font-bold text-[#0369a1] tabular-nums">
                                {formatStopwatchMs(verif?.verificationDurationMs)}
                              </td>
                              <td className="px-2 py-2 text-center">
                                <span className={`font-extrabold ${isDone ? 'text-[#0b7a4b]' : 'text-[#b45309]'}`}>
                                  {isDone ? 'Hecho' : 'Pendiente'}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  {verif && onOpenVerificationProof && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenVerificationProof(verif)}
                                      className="h-6 rounded border border-[#9ae0be] bg-[#e6f7ef] px-2 text-[10px] font-bold text-[#0b7a4b] hover:bg-[#d1fae5]"
                                    >
                                      Ver prueba
                                    </button>
                                  )}
                                  {onOpenVerifierPanel && (
                                    <button
                                      type="button"
                                      onClick={onOpenVerifierPanel}
                                      className="h-6 rounded border border-[#d6dee8] bg-white px-2 text-[10px] font-bold text-[#06143d] hover:bg-[#f4f6f9]"
                                    >
                                      {isDone ? 'Editar' : 'Verificar'}
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {refRows.length > 100 && (
                      <p className="border-t border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-center text-[11px] text-[#64748b]">
                        Mostrando los primeros 100 de {refRows.length} anuncios. Usa el buscador de referencia para localizar uno concreto.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Custom packs of listings verified today (hidden for verificador) */}
              {!isVerifierViewer &&
                onSaveVerifiedPack &&
                onDeleteVerifiedPack &&
                onToggleVerifiedPackActive && (
                  <VerifiedPacksManager
                    allListings={allListings}
                    verifications={verifications}
                    packs={verifiedPacks}
                    onSavePack={onSaveVerifiedPack}
                    onDeletePack={onDeleteVerifiedPack}
                    onTogglePackActive={onToggleVerifiedPackActive}
                  />
                )}

              {/* Per-verifier summary */}
              <div>
                <h3 className="mb-2 text-xs font-extrabold text-[#06143d]">
                  {isVerifierViewer ? 'Tu rendimiento' : 'Rendimiento por verificador'}
                </h3>
                {verifierUsers.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#cbd5e1] p-4 text-center text-xs text-[#64748b]">
                    Aún no hay verificadores dados de alta. Usa «Nuevo usuario» y elige el rol «Verificador».
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-[#e2e8f0]">
                    <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-bold text-[#475569]">
                          <th className="px-3 py-2">Verificador</th>
                          <th className="px-3 py-2 text-center">Jornadas</th>
                          <th className="px-3 py-2">Tiempo total</th>
                          <th className="px-3 py-2 text-center">Abiertos</th>
                          <th className="px-3 py-2 text-center">Verificados</th>
                          <th className="px-3 py-2 text-center">Capturas</th>
                          <th className="px-3 py-2">Estado</th>
                          <th className="px-3 py-2 text-right">Ficha</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f1f5f9]">
                        {verifierUsers.map((vu) => {
                          const st = computeVerifierStats(vu.uid, scopedSessions, allVerifs);
                          return (
                            <tr key={vu.uid} className="hover:bg-[#f8fafc]">
                              <td className="px-3 py-2.5">
                                <p className="font-bold text-[#06143d]">{vu.displayName}</p>
                                <p className="text-[11px] text-[#64748b]">{vu.email}</p>
                              </td>
                              <td className="px-3 py-2.5 text-center font-semibold tabular-nums">
                                {st.sessionsCount}
                              </td>
                              <td className="px-3 py-2.5 tabular-nums">
                                {formatDurationMs(st.totalDurationMs)}
                              </td>
                              <td className="px-3 py-2.5 text-center tabular-nums">
                                {st.totalAdsOpened}
                              </td>
                              <td className="px-3 py-2.5 text-center font-extrabold text-[#0b7a4b] tabular-nums">
                                {st.totalVerified}
                              </td>
                              <td className="px-3 py-2.5 text-center font-bold text-[#0073b7] tabular-nums">
                                {st.totalProofs}
                              </td>
                              <td className="px-3 py-2.5">
                                <span className={st.activeSession ? 'font-bold text-[#0b7a4b]' : 'text-[#64748b]'}>
                                  {st.activeSession ? 'Trabajando ahora' : 'Desconectado'}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => setSelectedUserId(vu.uid)}
                                  className="h-7 rounded border border-[#d6dee8] bg-white px-2.5 text-[11px] font-bold text-[#06143d] hover:bg-[#f4f6f9]"
                                >
                                  Ficha
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Filter controls for logs */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {!isVerifierViewer && (
                  <select
                    value={verifierFilterUid}
                    onChange={(e) => setVerifierFilterUid(e.target.value)}
                    className="h-8 rounded-lg border border-[#d6dee8] bg-white px-2.5 text-xs font-semibold text-[#06143d]"
                  >
                    <option value="all">Todos los verificadores</option>
                    {verifierUsers.map((vu) => (
                      <option key={vu.uid} value={vu.uid}>
                        {vu.displayName}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  value={verifStatusFilter}
                  onChange={(e) => setVerifStatusFilter(e.target.value as 'all' | VerificationStatus)}
                  className="h-8 rounded-lg border border-[#d6dee8] bg-white px-2.5 text-xs font-semibold text-[#06143d]"
                >
                  <option value="all">Todos los resultados</option>
                  <option value="publicado">Publicado y activo</option>
                  <option value="no_disponible">No disponible</option>
                  <option value="sin_contacto">Sin contacto</option>
                  <option value="dudoso">En revisión</option>
                </select>
              </div>

              {/* Verifications Audit Log */}
              <div>
                <h3 className="mb-2 text-xs font-extrabold text-[#06143d]">
                  {isVerifierViewer
                    ? `Histórico de anuncios verificados (${filteredVerifs.length})`
                    : `Auditoría de anuncios verificados (${filteredVerifs.length})`}
                </h3>
                {filteredVerifs.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#cbd5e1] p-4 text-center text-xs text-[#64748b]">
                    No hay verificaciones registradas con este filtro.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-[#e2e8f0]">
                    <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-bold text-[#475569]">
                          <th className="px-3 py-2">Ref. / Portal</th>
                          <th className="px-3 py-2">Verificador</th>
                          <th className="px-3 py-2">Entró al anuncio</th>
                          <th className="px-3 py-2">Guardó prueba</th>
                          <th className="px-3 py-2 text-center">Tiempo</th>
                          <th className="px-3 py-2">Resultado</th>
                          <th className="px-3 py-2">Contacto</th>
                          <th className="px-3 py-2 text-center">Pruebas</th>
                          <th className="px-3 py-2 text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f1f5f9]">
                        {filteredVerifs.slice(0, 120).map((v) => (
                          <tr key={v.id} className="hover:bg-[#f8fafc]">
                            <td className="px-3 py-2.5">
                              <p className="font-mono font-bold text-[#06143d]">
                                {v.rastreaReference || v.listingId}
                              </p>
                              <p className="text-[11px] text-[#64748b]">
                                {v.portal} · {v.portalRef || '—'}
                              </p>
                            </td>
                            <td className="px-3 py-2.5 font-semibold text-[#334155]">
                              {v.verifierName}
                            </td>
                            <td className="px-3 py-2.5 text-[#0369a1] tabular-nums">
                              {formatExactTimestampEs(v.clickedAdAt)}
                            </td>
                            <td className="px-3 py-2.5 text-[#06143d] tabular-nums">
                              {formatExactTimestampEs(v.verifiedAt)}
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono font-bold text-[#0369a1] tabular-nums">
                              {formatStopwatchMs(v.verificationDurationMs)}
                            </td>
                            <td className="px-3 py-2.5 font-bold">
                              <span
                                className={
                                  v.status === 'publicado'
                                    ? 'text-[#0b7a4b]'
                                    : v.status === 'no_disponible'
                                    ? 'text-[#b91c1c]'
                                    : 'text-[#b45309]'
                                }
                              >
                                {VERIFICATION_STATUS_LABELS[v.status]}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-[11px]">
                              <p className="font-semibold text-[#06143d]">
                                {v.advertiserNameConfirmed ? v.seenAdvertiserName || 'Sí' : 'Sin nombre'}
                              </p>
                              <p className="font-mono text-[#64748b]">
                                {v.phoneConfirmed ? v.seenPhoneMasked || 'Confirmado' : 'Sin tel.'}
                              </p>
                            </td>
                            <td className="px-3 py-2.5 text-center font-bold text-[#0073b7] tabular-nums">
                              {v.proofCount}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {onOpenVerificationProof && (
                                <button
                                  type="button"
                                  onClick={() => onOpenVerificationProof(v)}
                                  className="h-7 rounded border border-[#9ae0be] bg-[#e6f7ef] px-2.5 text-[11px] font-bold text-[#0b7a4b] hover:bg-[#d1fae5]"
                                >
                                  Ver prueba
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Shifts log */}
              <div>
                <h3 className="mb-2 text-xs font-extrabold text-[#06143d]">
                  Histórico de jornadas ({sortedSessions.length})
                </h3>
                {sortedSessions.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#cbd5e1] p-4 text-center text-xs text-[#64748b]">
                    Aún no hay jornadas registradas.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-[#e2e8f0]">
                    <table className="w-full min-w-[700px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-bold text-[#475569]">
                          <th className="px-3 py-2">Verificador</th>
                          <th className="px-3 py-2">Entrada</th>
                          <th className="px-3 py-2">Salida</th>
                          <th className="px-3 py-2">Duración</th>
                          <th className="px-3 py-2 text-center">Abiertos</th>
                          <th className="px-3 py-2 text-center">Verificados</th>
                          <th className="px-3 py-2">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f1f5f9]">
                        {sortedSessions.slice(0, 100).map((s) => (
                          <tr key={s.id} className="hover:bg-[#f8fafc]">
                            <td className="px-3 py-2.5 font-bold text-[#06143d]">
                              {s.verifierName}
                            </td>
                            <td className="px-3 py-2.5 tabular-nums">
                              {formatExactTimestampEs(s.startedAt)}
                            </td>
                            <td className="px-3 py-2.5 text-[#475569] tabular-nums">
                              {s.endedAt ? formatExactTimestampEs(s.endedAt) : 'En curso'}
                            </td>
                            <td className="px-3 py-2.5 font-semibold tabular-nums">
                              {formatDurationMs(getSessionDurationMs(s))}
                            </td>
                            <td className="px-3 py-2.5 text-center tabular-nums">
                              {s.adsOpenedCount}
                            </td>
                            <td className="px-3 py-2.5 text-center font-extrabold text-[#0b7a4b] tabular-nums">
                              {s.adsVerifiedCount}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={
                                  s.status === 'activa'
                                    ? 'font-bold text-[#0b7a4b]'
                                    : 'text-[#64748b]'
                                }
                              >
                                {s.status === 'activa' ? 'Activa' : 'Finalizada'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* ── TAB 3C: Leads & WhatsApp Templates ── */}
        {effectiveTab === 'potenciales' && (
          <CrmLeadsTab referralCode={effectiveViewer.user?.referralCode} />
        )}

        {/* ── TAB 4: Global Activity History ── */}
        {effectiveTab === 'historico' && (
          <div>
            <div className="flex flex-wrap items-center gap-2 border-b border-[#e2e8f0] p-4">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#94a3b8]" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Buscar acción, usuario o detalle..."
                  className="h-9 w-full rounded-lg border border-[#d6dee8] pl-9 pr-3 text-xs text-[#06143d]"
                />
              </div>
              <select
                value={historyTypeFilter}
                onChange={(e) =>
                  setHistoryTypeFilter(e.target.value as 'all' | CrmActivityType)
                }
                className="h-9 rounded-lg border border-[#d6dee8] bg-white px-3 text-xs font-semibold text-[#06143d]"
              >
                <option value="all">Todos los eventos</option>
                {Object.entries(CRM_ACTIVITY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            {visibleActivity.length === 0 ? (
              <p className="py-10 text-center text-sm text-[#64748b]">
                Aún no hay eventos registrados con este filtro.
              </p>
            ) : (
              <ul className="divide-y divide-[#f1f5f9]">
                {visibleActivity.slice(0, 120).map((ev) => (
                  <li
                    key={ev.id}
                    className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2">
                        <button
                          type="button"
                          onClick={() => setSelectedUserId(ev.userId)}
                          className="font-bold text-[#06143d] hover:text-[#ff4d36]"
                        >
                          {ev.userName}
                        </button>
                        <span className="text-[#cbd5e1]">·</span>
                        <span className="font-semibold text-[#475569]">
                          {CRM_ACTIVITY_LABELS[ev.type]}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[#06143d]">{ev.title}</p>
                      {ev.details && (
                        <p className="mt-0.5 text-[11px] text-[#64748b]">
                          {ev.details}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="text-[11px] text-[#64748b]">
                        {formatDateTimeEs(ev.createdAt)}
                      </p>
                      {typeof ev.amount === 'number' && ev.amount > 0 && (
                        <p className="mt-0.5 font-extrabold text-[#0b7a4b]">
                          {formatEurCrm(ev.amount)}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* ── TAB 5: Referral Links ── */}
        {effectiveTab === 'referidos' && (
          <div className="p-4 sm:p-5">
            <div className="mb-3 border-b border-[#e2e8f0] pb-3">
              <h2 className="text-sm font-extrabold text-[#06143d]">
                Enlaces de invitación y captación automática
              </h2>
              <p className="mt-0.5 text-xs text-[#64748b]">
                Cuando un usuario entra con uno de estos enlaces y se registra,
                queda asignado automáticamente debajo de ese distribuidor o
                afiliado.
              </p>
            </div>
            <div className="divide-y divide-[#f1f5f9]">
              {visibleUsers
                .filter((u) => u.role !== 'cliente')
                .map((u) => {
                  const url = buildReferralUrl(u.referralCode);
                  const waShare = `https://wa.me/?text=${encodeURIComponent(
                    `Regístrate en RastreaPisos para encontrar pisos y habitaciones directamente de particulares:\n${url}`
                  )}`;
                  const kidsCount = (childrenMap.get(u.uid) || []).length;
                  return (
                    <div
                      key={u.uid}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-[#06143d]">
                          {u.displayName}{' '}
                          <span className="font-semibold text-[#64748b]">
                            · {USER_ROLE_LABELS[u.role]} · {kidsCount} referidos
                          </span>
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-[#475569]">
                          {url}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopyReferral(u.referralCode)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#d6dee8] bg-white px-3 text-xs font-bold text-[#06143d] hover:bg-[#f4f6f9]"
                        >
                          {copiedCode === u.referralCode ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-[#0b7a4b]" />
                              <span>Copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copiar</span>
                            </>
                          )}
                        </button>
                        <a
                          href={waShare}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] px-3 text-xs font-bold text-[#15803d] hover:bg-[#dcfce7]"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          <span>Enviar</span>
                        </a>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        )}
      </div>

      {/* Modals & Drawer */}
      <CrmConditionsModal
        open={conditionsModalState.open}
        mode={conditionsModalState.mode}
        targetUser={conditionsModalState.targetUser}
        globalConditions={globalConditions}
        actorEmail={currentUserEmail}
        onClose={() =>
          setConditionsModalState({
            open: false,
            mode: 'global',
            targetUser: null,
          })
        }
        onSaveGlobal={onSaveGlobalConditions}
        onSaveUser={onSaveUserConditions}
      />

      <CrmCreateUserModal
        open={createModalOpen}
        viewerRole={effectiveViewer.role}
        viewerUid={effectiveViewer.uid}
        allVisibleUsers={visibleUsers}
        defaultParentId={createDefaultParentId}
        onClose={() => setCreateModalOpen(false)}
        onCreate={(record, openCondAfter) => {
          onCreateUser(record);
          if (openCondAfter) {
            setConditionsModalState({
              open: true,
              mode: 'user',
              targetUser: record,
            });
          }
        }}
      />

      <CrmUserDrawer
        user={selectedUser}
        allUsers={visibleUsers}
        activityEvents={activityEvents}
        globalConditions={globalConditions}
        canManageAll={canManageAll}
        onClose={() => setSelectedUserId(null)}
        onOpenConditions={(u) =>
          setConditionsModalState({
            open: true,
            mode: 'user',
            targetUser: u,
          })
        }
        onUpdateUser={onUpdateUser}
        onAddNote={onAddNote}
        onDeleteUser={onDeleteUser}
        verifierSessions={verifierSessions}
        verifications={Object.values(verifications)}
      />
    </div>
  );
}
