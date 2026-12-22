import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  FileCheck, 
  Plus, 
  UploadCloud, 
  Filter, 
  Search, 
  Download, 
  Clock, 
  CheckCircle2, 
  AlertTriangle,
  UserCheck,
  FileSpreadsheet,
  Check,
  X,
  AlertCircle
} from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader';
import { StatCard } from '../components/ui/StatCard';
import { DataTable, Column } from '../components/ui/DataTable';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { DeleteConfirmModal } from '../components/accounting/DeleteConfirmModal';
import { formatDate } from '../utils/formatters';
import { useToast } from '../contexts/ToastContext';
import { useCan } from '../hooks/useCan';
import { usePresetSearch } from '../hooks/useDeepOpen';
import { fetchVisas, saveVisasBatch, saveVisaImportBatch, updateVisa, deleteVisasBatch, VisaDoc } from '../services/visaService';
import { fetchVendors } from '../services/masterService';
import { fetchMofaReportRows, exportMofaReportExcel, exportMofaReportPDF } from '../services/mofaReportService';
import { TENANT } from '../config';
import { VendorDoc } from '../types/master';
import { logAuditEvent } from '../services/userService';
import { useAuth } from '../contexts/AuthContext';

/** Prefilled edit form for a visa record (Owner/Staff only). */
const VisaEditForm: React.FC<{
  visa: VisaDoc;
  vendors: VendorDoc[];
  saving: boolean;
  onCancel: () => void;
  onSave: (patch: Partial<VisaDoc>) => void;
}> = ({ visa, vendors, saving, onCancel, onSave }) => {
  const [name, setName] = useState(visa.pilgrimName);
  const [passport, setPassport] = useState(visa.passportNumber);
  const [nationality, setNationality] = useState(visa.nationality);
  const [gender, setGender] = useState(visa.gender || 'Male');
  const [age, setAge] = useState(String(visa.age ?? ''));
  const [issueDate, setIssueDate] = useState(visa.visaIssueDate || '');
  const [groupCode, setGroupCode] = useState(visa.groupCode);
  const [groupName, setGroupName] = useState(visa.groupName || '');
  const [vendorId, setVendorId] = useState(visa.vendorId || '');
  const [shirkaId, setShirkaId] = useState(visa.shirkaId || '');

  const fieldCls = "w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900";
  const labelCls = "block text-[10px] uppercase font-bold text-slate-500 mb-1";

  return (
    <div className="space-y-3">
      {visa.status === 'Distributed' && (
        <p className="text-[11px] bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-2 font-medium">
          This visa is already distributed — changing Group or Passport may affect its VV. Edit carefully.
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Mutamer Name *</label>
          <input className={fieldCls} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Passport Number *</label>
          <input className={fieldCls} value={passport} onChange={(e) => setPassport(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Nationality</label>
          <input className={fieldCls} value={nationality} onChange={(e) => setNationality(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Gender</label>
          <select className={fieldCls} value={gender} onChange={(e) => setGender(e.target.value)}>
            <option>Male</option>
            <option>Female</option>
          </select>
        </div>
        <div>
          <label className={labelCls}>Age</label>
          <input type="number" min="0" className={fieldCls} value={age} onChange={(e) => setAge(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Visa Issue Date</label>
          <input type="date" className={fieldCls} value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Group Code *</label>
          <input className={fieldCls} value={groupCode} onChange={(e) => setGroupCode(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Group Name</label>
          <input className={fieldCls} value={groupName} onChange={(e) => setGroupName(e.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <label className={labelCls}>Vendor / Shirka</label>
          <select
            className={fieldCls}
            value={`${vendorId}::${shirkaId}`}
            onChange={(e) => {
              const [vid, sid] = e.target.value.split('::');
              setVendorId(vid || '');
              setShirkaId(sid || '');
            }}
          >
            <option value="::">-- Select Vendor / Shirka --</option>
            {vendors.map((v) => {
              const shirkas = (v.shirkas || []).filter((s: any) => s.isActive !== false);
              if (shirkas.length === 0) {
                return <option key={v.id} value={`${v.id}::`}>{v.name}{v.vendorCode ? ` (${v.vendorCode})` : ''}</option>;
              }
              return (
                <optgroup key={v.id} label={`${v.name}${v.vendorCode ? ` (${v.vendorCode})` : ''}`}>
                  <option value={`${v.id}::`}>{v.name} — Company itself</option>
                  {shirkas.map((s: any) => (
                    <option key={s.id} value={`${v.id}::${s.id}`}>{s.name} — run by {s.operatorName}</option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </div>
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="outline" size="sm" onClick={onCancel} disabled={saving}>Cancel</Button>
        <Button
          variant="primary"
          size="sm"
          disabled={saving || !name.trim() || !passport.trim() || !groupCode.trim()}
          onClick={() => {
            const vnd = vendors.find((x) => x.id === vendorId);
            const shk = (vnd?.shirkas || []).find((s: any) => s.id === shirkaId);
            onSave({
              pilgrimName: name.trim(),
              passportNumber: passport.trim(),
              nationality: nationality.trim() || 'Pakistani',
              gender,
              age: age === '' ? undefined : Number(age),
              visaIssueDate: issueDate || undefined,
              groupCode: groupCode.trim(),
              groupName: groupName.trim() || undefined,
              vendorId: vendorId || undefined,
              shirkaId: shirkaId || undefined,
              shirkaName: vendorId ? (shk ? `${vnd!.name} — ${shk.name}` : vnd?.name) : undefined,
            });
          }}
        >
          {saving ? 'Saving…' : 'Save Changes'}
        </Button>
      </div>
    </div>
  );
};

export const VisasPage: React.FC = () => {
  const { success, error: showError, info } = useToast();
  const navigate = useNavigate();
  const { userProfile } = useAuth();
  const canCreate = useCan('Visas', 'create');
  const canManage = userProfile?.role === 'owner' || userProfile?.role === 'staff'; // Edit: Owner/Staff, never Agent
  const isOwner = userProfile?.role === 'owner'; // Delete: Owner only

  const [visas, setVisas] = useState<VisaDoc[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [search, setSearch] = useState('');
  const [statusTab, setStatusTab] = useState<'available' | 'distributed' | 'all'>('available');

  // Deep link: ?q=<term> presets the search filter (from profile timelines)
  usePresetSearch(setSearch);
  const [modalOpen, setModalOpen] = useState(false);

  // Manual Visa Form State
  const [manualName, setManualName] = useState('');
  const [manualPassport, setManualPassport] = useState('');
  const [manualNationality, setManualNationality] = useState('Pakistani');
  const [manualGroupCode, setManualGroupCode] = useState('GRP-2026-03');
  const [manualGroupName, setManualGroupName] = useState('Manual Umrah Group');
  const [manualGender, setManualGender] = useState('Male');
  const [manualAge, setManualAge] = useState<number>(30);
  const [manualIssueDate, setManualIssueDate] = useState(new Date().toISOString().split('T')[0]);

  // Edit / Delete visa (Owner/Staff only)
  const [editVisa, setEditVisa] = useState<VisaDoc | null>(null);
  const [editSaving, setEditSaving] = useState<boolean>(false);
  const [deleteVisa, setDeleteVisa] = useState<VisaDoc | null>(null);
  const [deletingVisa, setDeletingVisa] = useState<boolean>(false);
  const [manualVendorId, setManualVendorId] = useState('');
  const [manualShirkaId, setManualShirkaId] = useState('');

  // Import Wizard Modal States
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importStep, setImportStep] = useState<'upload' | 'preview' | 'importing'>('upload');
  const [parsedRows, setParsedRows] = useState<VisaDoc[]>([]);
  const [uploadDateTag, setUploadDateTag] = useState<string>(new Date().toISOString().split('T')[0]);
  const [vendors, setVendors] = useState<VendorDoc[]>([]);
  const [importVendorId, setImportVendorId] = useState('');
  const [importShirkaId, setImportShirkaId] = useState('');
  const [exportingMofa, setExportingMofa] = useState<'excel' | 'pdf' | null>(null);

  // Complete MoFA report: ALL uploaded visas in one Excel / one PDF, with
  // customer, Payable/Receivable amounts and exchange rates (Owner/Staff).
  const handleMofaReport = async (format: 'excel' | 'pdf') => {
    setExportingMofa(format);
    try {
      const rows = await fetchMofaReportRows();
      if (rows.length === 0) {
        showError('No MoFA visas uploaded yet — nothing to download.');
        return;
      }
      if (format === 'excel') {
        await exportMofaReportExcel(rows, TENANT.companyName);
      } else {
        await exportMofaReportPDF(rows, TENANT.companyName);
      }
      success(`MoFA report downloaded — ${rows.length} visas in one ${format === 'excel' ? 'Excel' : 'PDF'} file.`);
    } catch (err: any) {
      showError('MoFA report download failed: ' + (err?.message || err));
    } finally {
      setExportingMofa(null);
    }
  };

  const loadVisas = async () => {
    setLoading(true);
    try {
      const [vList, vndList] = await Promise.all([fetchVisas(), fetchVendors().catch(() => [])]);
      setVisas(vList);
      setVendors((vndList as VendorDoc[]).filter((v) => v.isActive !== false));
    } catch {
      showError('Failed to load visas directory.');
    } finally {
      setLoading(false);
    }
  };
  const resolveImportShirkaName = (): string => {
    const vnd = vendors.find((x) => x.id === importVendorId);
    if (!vnd) return '';
    const shk = (vnd.shirkas || []).find((s) => s.id === importShirkaId);
    return shk ? `${vnd.name} — ${shk.name}` : vnd.name;
  };

  React.useEffect(() => {
    loadVisas();
  }, []);

  const filteredVisas = useMemo(() => {
    const q = search.toLowerCase();
    return visas.filter(
      (v) =>
        (statusTab === 'all' ||
          (statusTab === 'distributed' ? v.status === 'Distributed' : v.status !== 'Distributed')) &&
        ((v.pilgrimName || '').toLowerCase().includes(q) ||
          (v.passportNumber || '').toLowerCase().includes(q) ||
          (v.groupCode || '').toLowerCase().includes(q) ||
          (v.nationality || '').toLowerCase().includes(q))
    );
  }, [visas, search, statusTab]);

  // Simple 8-column template for users WITHOUT the Nusuk file — same columns the importer reads
  const downloadVisaTemplate = async () => {
    const XLSX = await import('xlsx');
    const today = new Date().toISOString().split('T')[0];
    const rows = [
      ['Group Number', 'Group Name', 'Mutamer Name', 'Nationality', 'Gender', 'Passport Number', 'Mutamer Age', 'Visa Issue Date'],
      ['GRP-001', 'Karachi Group A', 'Muhammad Ahmed', 'Pakistani', 'Male', 'AB1234567', 35, today],
      ['GRP-001', 'Karachi Group A', 'Fatima Khan', 'Pakistani', 'Female', 'CD7654321', 28, today],
      ['GRP-002', 'Lahore Group B', 'Ali Raza', 'Pakistani', 'Male', 'EF1122334', 42, ''],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 14 }, { wch: 18 }, { wch: 20 }, { wch: 12 }, { wch: 8 }, { wch: 16 }, { wch: 12 }, { wch: 16 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Visas');
    XLSX.writeFile(wb, 'Visa-Import-Template.xlsx');
    success('Template downloaded — fill it and upload via Nusuk Excel Import.');
  };

  // Handle Excel File Upload & Parsing with In-File Duplicate Detection & Auto-Skip
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportFileName(file.name);
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        // Lazy-load xlsx only when actually importing (keeps initial bundle small)
        const XLSX = await import('xlsx');
        const bstr = evt.target?.result;
        const workbook = XLSX.read(bstr, { type: 'binary' });
        const wsname = workbook.SheetNames[0];
        const ws = workbook.Sheets[wsname];
        const data = XLSX.utils.sheet_to_json<any>(ws, { defval: '' });

        if (data.length === 0) {
          showError('The uploaded Excel file contains no valid rows.');
          return;
        }

        const todayStr = new Date().toISOString().split('T')[0];
        setUploadDateTag(todayStr);

        let rawMapped = data.map((row) => {
          const groupCode = String(row['Group Number'] || row['Group Code'] || row['GroupNo'] || 'GRP-IMPORT');
          const groupName = String(row['Group Name'] || row['GroupName'] || 'Imported Umrah Group');
          const pilgrimName = String(row['Mutamer Name'] || row['Passenger Name'] || row['Name'] || 'Unknown Pilgrim');
          const nationality = String(row['Nationality'] || 'Pakistani');
          const gender = String(row['Gender'] || row['Sex'] || row['IncentiveDiscountType'] || 'Male');
          const passportNumber = String(row['Passport Number'] || row['Passport'] || '').trim();
          const age = row['Mutamer Age'] || row['Age'] || 30;

          let rawDate = String(row['Visa Issue Date'] || row['Issue Date'] || row['Date'] || '').trim();
          let visaIssueDate = rawDate ? rawDate.split(' ')[0].split('T')[0] : '';

          return {
            groupCode,
            groupName,
            pilgrimName,
            nationality,
            gender,
            passportNumber,
            age,
            visaIssueDate,
            dateSource: 'original' as const,
          };
        });

        // Blank-date fallback chain per group
        const groupDateCounts = new Map<string, Map<string, number>>();
        rawMapped.forEach((r) => {
          if (r.visaIssueDate) {
            const dateMap = groupDateCounts.get(r.groupCode) || new Map<string, number>();
            dateMap.set(r.visaIssueDate, (dateMap.get(r.visaIssueDate) || 0) + 1);
            groupDateCounts.set(r.groupCode, dateMap);
          }
        });

        const groupMostCommonDate = new Map<string, string>();
        groupDateCounts.forEach((dateMap, gCode) => {
          let maxCount = -1;
          let bestDate = '';
          dateMap.forEach((count, d) => {
            if (count > maxCount) {
              maxCount = count;
              bestDate = d;
            }
          });
          if (bestDate) groupMostCommonDate.set(gCode, bestDate);
        });

        const dbPassports = new Set(visas.map(v => v.passportNumber));
        const filePassports = new Set<string>();

        const finalProcessed: VisaDoc[] = rawMapped.map((r, idx) => {
          let finalDate = r.visaIssueDate;
          let source: 'original' | 'auto' = 'original';

          if (!finalDate) {
            const commonDate = groupMostCommonDate.get(r.groupCode);
            if (commonDate) {
              finalDate = commonDate;
              source = 'auto';
            } else {
              finalDate = todayStr;
              source = 'auto';
            }
          }

          // Check DB duplicate OR in-file duplicate
          const inDbDuplicate = dbPassports.has(r.passportNumber);
          const inFileDuplicate = filePassports.has(r.passportNumber);
          const isDuplicate = inDbDuplicate || inFileDuplicate;

          if (r.passportNumber) {
            filePassports.add(r.passportNumber);
          }

          return {
            id: `visa-imp-${Date.now()}-${idx}`,
            pilgrimName: r.pilgrimName,
            passportNumber: r.passportNumber,
            nationality: r.nationality,
            groupCode: r.groupCode,
            groupName: r.groupName,
            gender: r.gender,
            age: r.age,
            visaIssueDate: finalDate,
            dateSource: source,
            status: 'Pending',
            createdAt: new Date().toISOString(),
            isDuplicate,
            skipImport: isDuplicate, // Auto-skip duplicates by default
          };
        });

        setParsedRows(finalProcessed);
        setImportStep('preview');
        const dupCount = finalProcessed.filter(r => r.isDuplicate).length;
        success(`Parsed ${finalProcessed.length} rows. Auto-skipped ${dupCount} duplicate passports.`);
      } catch (err: any) {
        showError('Failed to parse Excel workbook: ' + (err.message || 'Invalid format'));
      }
    };
    reader.readAsBinaryString(file);
  };

  const handleToggleSkip = (id: string) => {
    setParsedRows(prev => prev.map(r => r.id === id ? { ...r, skipImport: !r.skipImport } : r));
  };

  const handleUpdateRowField = (id: string, field: keyof VisaDoc, val: any) => {
    setParsedRows(prev => prev.map(r => r.id === id ? { ...r, [field]: val } : r));
  };

  // Group-wise counts in preview
  const previewGroupSummary = useMemo(() => {
    const map = new Map<string, { count: number; skipped: number }>();
    parsedRows.forEach(r => {
      const cur = map.get(r.groupCode) || { count: 0, skipped: 0 };
      cur.count += 1;
      if (r.skipImport) cur.skipped += 1;
      map.set(r.groupCode, cur);
    });
    return Array.from(map.entries()).map(([code, data]) => ({ code, ...data }));
  }, [parsedRows]);

  const handleConfirmImport = async () => {
    if (!importVendorId) {
      showError('Please select the Sub-Vendor for this upload first — every visa must carry a Sub-Vendor stamp.');
      return;
    }
    const shirkaName = resolveImportShirkaName();
    const validRowsToImport = parsedRows.filter(r => !r.skipImport && r.passportNumber).map((r) => ({
      ...r,
      vendorId: importVendorId,
      shirkaId: importShirkaId || undefined,
      shirkaName: shirkaName || undefined,
    }));
    const skippedCount = parsedRows.filter(r => r.skipImport).length;

    setImportStep('importing');
    try {
      if (validRowsToImport.length > 0) {
        await saveVisasBatch(validRowsToImport);
      }

      // Save Visa Import Batch Doc
      await saveVisaImportBatch({
        id: `batch-${Date.now()}`,
        fileName: importFileName || 'nusuk_import.xlsx',
        uploadedBy: userProfile?.name || 'Operator',
        uploadedAt: new Date().toISOString(),
        totalRows: parsedRows.length,
        importedRows: validRowsToImport.length,
        skippedDuplicates: skippedCount,
        vendorId: importVendorId || undefined,
        shirkaId: importShirkaId || undefined,
        shirkaName: shirkaName || undefined,
      });

      // Write audit log entry
      if (userProfile) {
        await logAuditEvent({
          action: 'IMPORT_VISA_BATCH',
          userId: userProfile.uid,
          userName: userProfile.name || 'User',
          userEmail: userProfile.email,
          userRole: userProfile.role,
          details: { fileName: importFileName, importedRows: validRowsToImport.length, skippedDuplicates: skippedCount },
        });
      }

      success(`Successfully imported ${validRowsToImport.length} visa records (${skippedCount} duplicates auto-skipped).`);
      setImportModalOpen(false);
      setImportStep('upload');
      loadVisas();
    } catch {
      showError('Failed to save imported visa batch.');
      setImportStep('preview');
    }
  };

  // Handle Manual Visa Application Submission
  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName || !manualPassport) {
      showError('Applicant Name and Passport Number are required.');
      return;
    }
    // Duplicate check — same passport must not be added twice
    const dupPassport = visas.find(
      (v) => (v.passportNumber || '').trim().toUpperCase() === manualPassport.trim().toUpperCase()
    );
    if (dupPassport) {
      showError(
        `Passport ${manualPassport} already exists (${dupPassport.pilgrimName}, ${dupPassport.groupCode}, status: ${dupPassport.status}). Duplicate not added.`
      );
      return;
    }

    try {
      if (!manualVendorId) {
        showError('Please select the Sub-Vendor for this visa — every visa must carry a Sub-Vendor stamp.');
        return;
      }
      const mvnd = vendors.find((x) => x.id === manualVendorId);
      const mshk = (mvnd?.shirkas || []).find((s: any) => s.id === manualShirkaId);
      const newVisa: VisaDoc = {
        id: `visa-manual-${Date.now()}`,
        pilgrimName: manualName,
        passportNumber: manualPassport,
        nationality: manualNationality,
        groupCode: manualGroupCode,
        groupName: manualGroupName,
        gender: manualGender,
        age: manualAge,
        visaIssueDate: manualIssueDate || new Date().toISOString().split('T')[0],
        dateSource: 'original',
        status: 'Pending',
        createdAt: new Date().toISOString(),
        isDuplicate: false,
        skipImport: false,
        vendorId: manualVendorId,
        shirkaId: manualShirkaId || undefined,
        shirkaName: (mshk ? `${mvnd!.name} — ${mshk.name}` : mvnd?.name) || undefined,
      };

      await saveVisasBatch([newVisa]);

      if (userProfile) {
        await logAuditEvent({
          action: 'CREATE_VISA',
          userId: userProfile.uid,
          userName: userProfile.name || 'User',
          userEmail: userProfile.email,
          userRole: userProfile.role,
          targetUserId: newVisa.id,
          targetUserName: manualName,
          details: { passportNumber: manualPassport, groupCode: manualGroupCode },
        });
      }

      success(`Visa application for "${manualName}" registered successfully.`);
      setModalOpen(false);
      setManualName('');
      setManualPassport('');
      setManualIssueDate(new Date().toISOString().split('T')[0]);
      loadVisas();
    } catch (err: any) {
      showError(err.message || 'Failed to register manual visa application.');
    }
  };

  const handleSaveVisaEdit = async (patch: Partial<VisaDoc>) => {
    if (!editVisa || !userProfile) return;
    setEditSaving(true);
    try {
      await updateVisa(editVisa.id, patch, userProfile);
      success('Visa record updated.');
      setEditVisa(null);
      await loadVisas();
    } catch (e: any) {
      showError(e.message || 'Failed to update visa.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleDeleteVisa = async () => {
    if (!deleteVisa) return;
    setDeletingVisa(true);
    try {
      await deleteVisasBatch([deleteVisa.id]);
      success(`Visa for ${deleteVisa.pilgrimName} deleted.`);
      setDeleteVisa(null);
      await loadVisas();
    } catch (e: any) {
      showError(e.message || 'Failed to delete visa.');
    } finally {
      setDeletingVisa(false);
    }
  };

  const columns: Column<VisaDoc>[] = [
    {
      key: 'pilgrimName',
      header: 'Mutamer & Passport',
      sortable: true,
      render: (row) => (
        <div>
          <span className="font-semibold text-slate-900 block">{row.pilgrimName}</span>
          <span className="text-xs font-mono text-slate-500">
            {row.passportNumber} • {row.nationality} {row.gender ? `• ${row.gender}` : ''}
          </span>
        </div>
      ),
    },
    {
      key: 'groupCode',
      header: 'Group Info',
      sortable: true,
      render: (row) => (
        <div>
          <span className="font-mono font-bold text-[var(--theme-primary)]">{row.groupCode}</span>
          <span className="text-xs text-slate-500 block">{row.groupName || 'Umrah Group'}</span>
        </div>
      ),
    },
    {
      key: 'visaIssueDate',
      header: 'Issue Date',
      sortable: true,
      render: (row) => (
        <span className="text-xs font-mono text-slate-600">
          {row.visaIssueDate || 'N/A'} {row.dateSource === 'auto' && <span className="text-[10px] bg-amber-100 text-amber-800 px-1 rounded ml-1 font-sans">auto</span>}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      align: 'center',
      render: (row) => {
        if (row.status === 'Distributed') return <Badge variant="success" dot>Distributed</Badge>;
        if (row.status === 'Approved') return <Badge variant="navy" dot>Approved</Badge>;
        return <Badge variant="gold" dot>Pending</Badge>;
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'center',
      render: (row) => (
        <div className="flex items-center justify-center gap-1.5">
          {canManage && (
            <Button variant="outline" size="sm" onClick={() => setEditVisa(row)}>
              Edit
            </Button>
          )}
          {isOwner && (
            <Button variant="danger" size="sm" onClick={() => setDeleteVisa(row)}>
              Delete
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Visa Inventory & Nusuk Imports"
        subtitle="Manage imported visa stock, Nusuk Excel batch uploads, and manual applications."
        breadcrumbs={[
          { label: 'Dashboard', href: '/' },
          { label: 'Visas' }
        ]}
        actions={
          canCreate ? (
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              leftIcon={<UploadCloud className="w-4 h-4 text-white" />}
              onClick={() => {
                setImportVendorId(''); setImportShirkaId(''); setImportStep('upload'); setParsedRows([]);
                setImportModalOpen(true);
                setImportStep('upload');
                setParsedRows([]);
              }}
              className="bg-[#0e2c4c] hover:bg-[#1a4473] text-white"
            >
              Nusuk Excel Import
            </Button>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Download className="w-4 h-4" />}
              onClick={downloadVisaTemplate}
              title="Simple 8-column template — for uploads without the Nusuk file"
            >
              Visa Template
            </Button>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() => { setManualVendorId(''); setManualShirkaId(''); setManualIssueDate(new Date().toISOString().split('T')[0]); setModalOpen(true); }}
            >
              New Visa Application
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate('/visas/distribution')}
              className="bg-[#c9a227] hover:bg-[#b8941f] text-[var(--theme-primary)] font-bold"
              title="Group-code-wise manual distribution to B2B agents"
            >
              Distribute to Agents
              {visas.filter(v => v.status !== 'Distributed').length > 0 && (
                <span className="ml-1.5 inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded-full bg-[#0e2c4c] text-white text-[11px] font-bold">
                  {visas.filter(v => v.status !== 'Distributed').length}
                </span>
              )}
            </Button>
          </div>
          ) : undefined
        }
      />

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <StatCard
          label="Total Visas"
          value={visas.length}
          icon={<FileCheck className="w-5 h-5" />}
          trend={{ value: 12, label: 'this month' }}
        />
        <StatCard
          label="Distributed"
          value={visas.filter(v => v.status === 'Distributed').length}
          icon={<UserCheck className="w-5 h-5" />}
        />
        <StatCard
          label="Pending / Available"
          value={visas.filter(v => v.status !== 'Distributed').length}
          icon={<Clock className="w-5 h-5" />}
        />
        <StatCard
          label="Unique Groups"
          value={new Set(visas.map(v => v.groupCode)).size}
          icon={<FileSpreadsheet className="w-5 h-5" />}
        />
      </div>

      {/* Status Tabs: distributed visas stay out of the working list */}
      <div className="flex items-center gap-2">
        {([
          { key: 'available', label: 'Available' },
          { key: 'distributed', label: 'Distributed' },
          { key: 'all', label: 'All' },
        ] as const).map((tab) => {
          const count =
            tab.key === 'all' ? visas.length
            : tab.key === 'distributed' ? visas.filter((v) => v.status === 'Distributed').length
            : visas.filter((v) => v.status !== 'Distributed').length;
          const active = statusTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusTab(tab.key)}
              className={`px-4 py-2 rounded-full text-xs font-bold transition ${
                active ? 'bg-[#0e2c4c] text-white shadow' : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-400'
              }`}
            >
              {tab.label}
              <span className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] ${active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter & Table */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search mutamer name, passport, group..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Filter className="w-3.5 h-3.5" />}
              onClick={() => info('Filter active.')}
            >
              Filter
            </Button>
            {canManage && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Download className="w-3.5 h-3.5" />}
                  disabled={exportingMofa !== null}
                  onClick={() => handleMofaReport('excel')}
                  title="All uploaded MoFA visas in one Excel — customer, amounts and exchange rates"
                >
                  {exportingMofa === 'excel' ? 'Preparing…' : 'MoFA Excel'}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Download className="w-3.5 h-3.5" />}
                  disabled={exportingMofa !== null}
                  onClick={() => handleMofaReport('pdf')}
                  title="All uploaded MoFA visas in one PDF — customer, amounts and exchange rates"
                >
                  {exportingMofa === 'pdf' ? 'Preparing…' : 'MoFA PDF'}
                </Button>
              </>
            )}
          </div>
        </div>

        <DataTable
          columns={columns}
          data={filteredVisas}
          keyExtractor={(row) => row.id}
          onRowClick={(row) => info(`Applicant selected: ${row.pilgrimName} (${row.passportNumber})`)}
        />
      </div>

      {/* Nusuk Excel Import Wizard Modal */}
      <Modal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Nusuk Excel Visa Batch Import Wizard"
        subtitle="Upload Nusuk Excel workbook. Auto-skips duplicates, checks in-file & DB passports, and logs batch audit."
        size="xl"
        footer={
          <div className="flex items-center justify-between w-full">
            {importStep === 'preview' ? (
              <>
                <Button variant="outline" size="sm" onClick={() => setImportStep('upload')}>
                  ← Upload Different File
                </Button>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => setImportModalOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleConfirmImport}
                    className="bg-[#0e2c4c] hover:bg-[#1a4473] text-white font-bold"
                  >
                    Confirm & Import Valid Rows ({parsedRows.filter(r => !r.skipImport).length}) →
                  </Button>
                </div>
              </>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setImportModalOpen(false)}>
                Close
              </Button>
            )}
          </div>
        }
      >
        {importStep === 'upload' && (
          <div className="p-8 text-center space-y-4 border-2 border-dashed border-slate-300 rounded-2xl bg-slate-50">
            <div className="w-16 h-16 bg-navy-50 text-[var(--theme-primary)] rounded-2xl flex items-center justify-center mx-auto shadow-inner">
              <UploadCloud className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-900">Upload Nusuk Excel Workbook (.xlsx / .xls)</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Duplicates within file or database are automatically skipped and counted.
                No Nusuk file?{' '}
                <button
                  type="button"
                  onClick={downloadVisaTemplate}
                  className="text-[var(--theme-primary)] font-bold hover:underline"
                >
                  Download the simple 8-column template
                </button>{' '}
                instead — same upload works.
              </p>
            </div>
            <div className="max-w-md mx-auto text-left">
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Sub-Vendor for this upload <span className="text-red-500">*</span>
              </label>
              <select
                value={`${importVendorId}::${importShirkaId}`}
                onChange={(e) => {
                  const [vid, sid] = e.target.value.split('::');
                  setImportVendorId(vid || '');
                  setImportShirkaId(sid || '');
                }}
                className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold"
              >
                <option value="::">-- Select Sub-Vendor (whose visas are these?) --</option>
                {vendors.map((v) => {
                  const shirkas = (v.shirkas || []).filter((s: any) => s.isActive !== false);
                  if (shirkas.length === 0) {
                    return <option key={v.id} value={`${v.id}::`}>{v.name}{v.vendorCode ? ` (${v.vendorCode})` : ''}</option>;
                  }
                  return (
                    <optgroup key={v.id} label={`${v.name}${v.vendorCode ? ` (${v.vendorCode})` : ''}`}>
                      <option value={`${v.id}::`}>{v.name} — Company itself (no Sub-Vendor)</option>
                      {shirkas.map((s: any) => (
                        <option key={s.id} value={`${v.id}::${s.id}`}>{s.name} — run by {s.operatorName}</option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
              <p className="text-[11px] text-slate-500 mt-1">Upload each Sub-Vendor's file separately — every visa will carry this Sub-Vendor's stamp.</p>
            </div>
            <div>
              <label className={`inline-block px-4 py-2.5 font-bold rounded-xl text-xs shadow transition ${importVendorId ? 'bg-[#0e2c4c] hover:bg-[#1a4473] text-white cursor-pointer' : 'bg-slate-300 text-slate-500 cursor-not-allowed'}`}>
                <span>Browse Excel File</span>
                <input
                  type="file"
                  accept=".xlsx, .xls, .csv"
                  onChange={handleFileUpload}
                  disabled={!importVendorId}
                  className="hidden"
                />
              </label>
              {!importVendorId && (
                <p className="text-[11px] text-amber-700 font-semibold mt-2">Select a Sub-Vendor above first, then browse for the file.</p>
              )}
            </div>
          </div>
        )}

        {importStep === 'preview' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row items-center justify-between bg-slate-100 p-3 rounded-xl gap-3">
              <div>
                <span className="text-xs font-bold text-slate-900">Preview Parsed Rows ({parsedRows.length} total)</span>
                <p className="text-[11px] text-slate-500">Duplicates are auto-skipped. Mutamer Age is fully editable below.</p>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono">
                <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded font-bold">
                  Importing: {parsedRows.filter(r => !r.skipImport).length}
                </span>
                <span className="bg-amber-100 text-amber-800 px-2 py-0.5 rounded font-bold">
                  Auto-Skipped Duplicates: {parsedRows.filter(r => r.skipImport).length}
                </span>
              </div>
            </div>

            {/* Group-wise Counts Summary */}
            <div className="flex items-center gap-2 flex-wrap bg-navy-50 p-3 rounded-xl border border-navy-100">
              <span className="text-xs font-bold text-[var(--theme-primary)] uppercase tracking-wider">Group-Wise Counts:</span>
              {previewGroupSummary.map(g => (
                <span key={g.code} className="text-xs font-mono bg-white text-slate-800 px-2 py-1 rounded-lg border border-slate-200 shadow-2xs font-semibold">
                  {g.code}: <strong className="text-[var(--theme-primary)]">{g.count - g.skipped}</strong> valid ({g.skipped} skipped)
                </span>
              ))}
            </div>

            <div className="max-h-96 overflow-y-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 text-slate-700 uppercase font-bold text-[10px] tracking-wider sticky top-0 border-b border-slate-200">
                  <tr>
                    <th className="p-2.5">Status</th>
                    <th className="p-2.5">Group #</th>
                    <th className="p-2.5">Mutamer Name</th>
                    <th className="p-2.5">Passport #</th>
                    <th className="p-2.5">Gender</th>
                    <th className="p-2.5">Age</th>
                    <th className="p-2.5">Issue Date</th>
                    <th className="p-2.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {parsedRows.map((row) => (
                    <tr key={row.id} className={row.skipImport ? 'opacity-50 bg-amber-50/40' : ''}>
                      <td className="p-2.5 whitespace-nowrap">
                        {row.isDuplicate ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded font-bold">
                            <AlertTriangle className="w-3 h-3" /> Duplicate (Auto-Skipped)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded font-bold">
                            <CheckCircle2 className="w-3 h-3" /> Valid
                          </span>
                        )}
                      </td>
                      <td className="p-2.5 font-mono text-[var(--theme-primary)] font-bold">{row.groupCode}</td>
                      <td className="p-2.5 font-semibold text-slate-900">{row.pilgrimName}</td>
                      <td className="p-2.5 font-mono text-slate-700">{row.passportNumber}</td>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={row.gender || ''}
                          onChange={(e) => handleUpdateRowField(row.id, 'gender', e.target.value)}
                          className="w-24 p-1 bg-slate-50 border border-slate-200 rounded text-xs"
                        />
                      </td>
                      <td className="p-2.5 font-mono">
                        <input
                          type="number"
                          value={row.age || 30}
                          onChange={(e) => handleUpdateRowField(row.id, 'age', parseInt(e.target.value) || 0)}
                          className="w-16 p-1 bg-slate-50 border border-slate-200 rounded text-xs font-mono font-bold"
                        />
                      </td>
                      <td className="p-2.5 font-mono">
                        <input
                          type="date"
                          value={row.visaIssueDate || ''}
                          onChange={(e) => handleUpdateRowField(row.id, 'visaIssueDate', e.target.value)}
                          className="w-32 p-1 bg-slate-50 border border-slate-200 rounded text-xs"
                        />
                        {row.dateSource === 'auto' && (
                          <span className="text-[9px] bg-amber-100 text-amber-800 px-1 rounded ml-1 font-sans">auto</span>
                        )}
                      </td>
                      <td className="p-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleSkip(row.id)}
                          className={`px-2 py-1 rounded text-[11px] font-bold ${
                            row.skipImport 
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700' 
                              : 'bg-amber-600 text-white hover:bg-amber-700'
                          }`}
                        >
                          {row.skipImport ? 'Include' : 'Skip'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {importStep === 'importing' && (
          <div className="py-12 text-center space-y-4">
            <div className="w-12 h-12 border-4 border-[#0e2c4c] border-t-transparent rounded-full animate-spin mx-auto" />
            <div className="text-sm font-bold text-slate-900">Saving imported visa batch & writing audit log...</div>
          </div>
        )}
      </Modal>

      {/* New Application Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Register New Visa Application"
        subtitle="Manual single visa registration form (Persists to database)"
        size="md"
      >
        <form onSubmit={handleManualSubmit} className="space-y-4">
          <Input 
            label="Applicant Full Name" 
            placeholder="As written in passport" 
            required 
            value={manualName}
            onChange={(e) => setManualName(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-4">
            <Input 
              label="Passport Number" 
              placeholder="e.g. AB1234567" 
              required 
              value={manualPassport}
              onChange={(e) => setManualPassport(e.target.value)}
            />
            <Input 
              label="Nationality" 
              placeholder="e.g. Pakistani" 
              value={manualNationality}
              onChange={(e) => setManualNationality(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input 
              label="Group Code" 
              placeholder="e.g. GRP-2026-03" 
              value={manualGroupCode}
              onChange={(e) => setManualGroupCode(e.target.value)}
            />
            <Input 
              label="Gender" 
              placeholder="Male / Female" 
              value={manualGender}
              onChange={(e) => setManualGender(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input 
              label="Mutamer Age" 
              type="number"
              placeholder="Age" 
              value={manualAge}
              onChange={(e) => setManualAge(parseInt(e.target.value) || 0)}
            />
            <Input 
              label="Group Name" 
              placeholder="Group Name" 
              value={manualGroupName}
              onChange={(e) => setManualGroupName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input
              label="Visa Issue Date"
              type="date"
              value={manualIssueDate}
              onChange={(e) => setManualIssueDate(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Sub-Vendor <span className="text-red-500">*</span>
            </label>
            <select
              value={`${manualVendorId}::${manualShirkaId}`}
              onChange={(e) => {
                const [vid, sid] = e.target.value.split('::');
                setManualVendorId(vid || '');
                setManualShirkaId(sid || '');
              }}
              required
              className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold"
            >
              <option value="::">-- Select Sub-Vendor --</option>
              {vendors.map((v) => {
                const shirkas = (v.shirkas || []).filter((s: any) => s.isActive !== false);
                if (shirkas.length === 0) {
                  return <option key={v.id} value={`${v.id}::`}>{v.name}</option>;
                }
                return (
                  <optgroup key={v.id} label={v.name}>
                    {shirkas.map((s: any) => (
                      <option key={s.id} value={`${v.id}::${s.id}`}>{s.name} — run by {s.operatorName}</option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" size="sm" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" size="sm" className="bg-[#0e2c4c] hover:bg-[#1a4473] text-white">Submit & Save</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Visa Modal (Owner/Staff only) */}
      <Modal
        isOpen={!!editVisa}
        onClose={() => !editSaving && setEditVisa(null)}
        title={`Edit Visa — ${editVisa?.passportNumber || ''}`}
        subtitle={editVisa ? `${editVisa.pilgrimName} • Group ${editVisa.groupCode}` : ''}
        size="lg"
      >
        {editVisa && (
          <VisaEditForm
            key={editVisa.id}
            visa={editVisa}
            vendors={vendors}
            saving={editSaving}
            onCancel={() => setEditVisa(null)}
            onSave={handleSaveVisaEdit}
          />
        )}
      </Modal>

      {/* Delete Visa (Owner/Staff only) */}
      <DeleteConfirmModal
        isOpen={!!deleteVisa}
        onClose={() => !deletingVisa && setDeleteVisa(null)}
        title={`Delete Visa — ${deleteVisa?.passportNumber || ''}`}
        recordLabel={deleteVisa ? `${deleteVisa.pilgrimName} • ${deleteVisa.passportNumber} • Group ${deleteVisa.groupCode}` : ''}
        deleting={deletingVisa}
        onConfirm={handleDeleteVisa}
      />
    </div>
  );
};
