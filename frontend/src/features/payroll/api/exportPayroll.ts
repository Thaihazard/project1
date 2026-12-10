import api from '@/lib/axios';
import type { IPayPeriod, IPaySlip, ISyncPayrollMLResult } from '../types/payroll.types';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function exportPayroll(payPeriodId: string): Promise<void> {
  const { data } = await api.get<Blob>('/payroll/export', {
    params: { payPeriodId },
    responseType: 'blob',
  });
  triggerDownload(data, `payroll-${payPeriodId}.xlsx`);
}

export async function exportPayrollMLCsv(payPeriodId: string): Promise<void> {
  const { data } = await api.get<Blob>('/payroll/export-ml-csv', {
    params: { payPeriodId },
    responseType: 'blob',
  });
  triggerDownload(data, `salary-data-ml-${payPeriodId}.csv`);
}

export async function syncPayrollToML(payPeriodId: string, retrain = true): Promise<ISyncPayrollMLResult> {
  const { data } = await api.post<ISyncPayrollMLResult>(
    `/payroll/periods/${encodeURIComponent(payPeriodId)}/sync-ml`,
    null,
    { params: { retrain } },
  );
  return data;
}

export async function getPayPeriods(): Promise<IPayPeriod[]> {
  const { data } = await api.get<IPayPeriod[]>('/payroll/periods');
  return data;
}

export async function createPayPeriod(payload: { id?: string; name: string; startDate: string; endDate: string }): Promise<IPayPeriod> {
  const { data } = await api.post<IPayPeriod>('/payroll/periods', payload);
  return data;
}

export async function updateDraftPaySlip(
  paySlipId: string,
  payload: { allowances?: number; bonus?: number; otherDeductions?: number },
): Promise<IPaySlip> {
  const { data } = await api.patch<IPaySlip>(`/payroll/payslips/${encodeURIComponent(paySlipId)}`, payload);
  return data;
}
