import { useEffect, useMemo, useState } from 'react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import {
  fetchBackendDataSnapshot,
  refreshBackendDataSnapshot
} from '../services/backendDataService';
import { publishSnapshotSync } from '../services/snapshotSyncService';
import {
  buildRouteDaysSummary,
  cleanupOldAttendanceRecords,
  createBusSchedule,
  deleteAllAttendanceRecords,
  deleteAttendanceByWeekKey,
  deleteBusSchedule,
  deleteWeeklyWindowConfig,
  fetchAttendanceInsights,
  fetchBookingControlConfig,
  fetchBusBookingInsights,
  resetBusBookingsAndCounters,
  fetchSchedulesByType,
  fetchWeeklyWindowConfig,
  saveBookingControlConfig,
  saveWeeklyWindowConfig,
  toggleBusScheduleActive,
  updateBusSchedule
} from '../services/adminService';

const WEEK_DAYS = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
const ADMIN_NAV_ITEMS = [
  { key: 'attendance', label: 'إحصائيات الحضور', icon: 'fa-chart-line' },
  { key: 'supervisor-attendance', label: 'تسجيلات المشرفين', icon: 'fa-user-check' },
  { key: 'early-bus', label: 'الباص البدري', icon: 'fa-sun' },
  { key: 'late-bus', label: 'الباص المتأخر', icon: 'fa-moon' },
  { key: 'bookings', label: 'الحجوزات', icon: 'fa-ticket' },
  { key: 'weekly', label: 'إدارة الأسبوع', icon: 'fa-calendar-week' },
  { key: 'general-analytics', label: 'التحليلات', icon: 'fa-chart-pie' },
  { key: 'settings', label: 'الإعدادات', icon: 'fa-gear' }
];

function getSupervisorAttendanceTypeLabel(type) {
  if (type === 'going') {
    return 'ذهاب';
  }

  if (type === 'return') {
    return 'عودة';
  }

  if (type === 'early_bus') {
    return 'باص بدري';
  }

  if (type === 'late_bus') {
    return 'باص متأخر';
  }

  return String(type || '-');
}

function formatRouteNameWithCode(routeNameValue, routeCodeValue) {
  const routeName = String(routeNameValue || '').trim();
  const routeCode = String(routeCodeValue || '').trim();

  if (routeName && routeCode) {
    return `${routeName} (${routeCode})`;
  }

  return routeName || routeCode || '';
}

function getSupervisorAttendanceGroupTarget(record, resolveRouteLabelByCode) {
  const attendanceType = String(record?.attendanceType || '').trim();
  const routeCode = String(record?.recordedRouteCode || record?.studentRouteCode || '').trim();
  const busName = String(record?.busName || '').trim();
  const departureTime = String(record?.departureTime || '').trim();

  if (attendanceType === 'going' || attendanceType === 'return') {
    if (routeCode && typeof resolveRouteLabelByCode === 'function') {
      const routeLabel = String(resolveRouteLabelByCode(routeCode) || '').trim();
      if (routeLabel) {
        return `الخط ${routeLabel}`;
      }
    }

    return routeCode ? `الخط ${routeCode}` : 'بدون خط';
  }

  if (attendanceType === 'early_bus' || attendanceType === 'late_bus') {
    if (busName && departureTime) {
      return `${busName} (${departureTime})`;
    }

    return busName || 'بدون باص';
  }

  return routeCode || busName || '-';
}

function createReportNode({ title, subtitleLines = [], sections = [], includeBrandHeader = false }) {
  const root = document.createElement('div');
  root.style.width = '1000px';
  root.style.background = 'linear-gradient(180deg, #fff7f7 0%, #ffffff 220px)';
  root.style.color = '#111827';
  root.style.padding = '26px';
  root.style.direction = 'rtl';
  root.style.textAlign = 'right';
  root.style.fontFamily = 'Almarai, Segoe UI, Tahoma, sans-serif';
  root.style.position = 'fixed';
  root.style.left = '-10000px';
  root.style.top = '0';
  root.style.zIndex = '-1';

  if (includeBrandHeader) {
    const brandWrap = document.createElement('div');
    brandWrap.style.position = 'relative';
    brandWrap.style.borderRadius = '14px';
    brandWrap.style.overflow = 'hidden';
    brandWrap.style.marginBottom = '12px';
    brandWrap.style.minHeight = '130px';
    brandWrap.style.border = '1px solid #fecaca';
    brandWrap.style.background = 'linear-gradient(180deg, #fff1f2 0%, #ffffff 100%)';

    const brandImage = document.createElement('img');
    brandImage.src = '/assets/Img/aiu-o-bus-background.svg';
    brandImage.alt = 'AIU O-BUS';
    brandImage.style.width = '100%';
    brandImage.style.height = '130px';
    brandImage.style.objectFit = 'cover';
    brandImage.style.opacity = '0.95';
    brandImage.style.filter = 'none';
    brandImage.style.display = 'block';
    brandWrap.appendChild(brandImage);

    root.appendChild(brandWrap);
  }

  const heading = document.createElement('h2');
  heading.textContent = title;
  heading.style.margin = '0 0 10px';
  heading.style.color = '#111827';
  heading.style.fontSize = '26px';
  heading.style.fontWeight = '800';
  root.appendChild(heading);

  const headingBar = document.createElement('div');
  headingBar.style.height = '4px';
  headingBar.style.width = '100%';
  headingBar.style.borderRadius = '999px';
  headingBar.style.background = 'linear-gradient(90deg, #dc2626 0%, #b91c1c 55%, #7f1d1d 100%)';
  headingBar.style.margin = '0 0 12px';
  root.appendChild(headingBar);

  for (const line of subtitleLines) {
    const p = document.createElement('p');
    p.textContent = line;
    p.style.margin = '0 0 7px';
    p.style.fontWeight = '700';
    p.style.color = '#374151';
    root.appendChild(p);
  }

  for (const section of sections) {
    const sectionBox = document.createElement('section');
    sectionBox.style.border = '1px solid #fee2e2';
    sectionBox.style.borderRadius = '12px';
    sectionBox.style.padding = '13px';
    sectionBox.style.marginTop = '14px';
    sectionBox.style.background = '#ffffff';
    sectionBox.style.boxShadow = '0 12px 26px -26px rgba(0, 0, 0, 0.45)';

    const sectionTitle = document.createElement('h3');
    sectionTitle.textContent = section.title;
    sectionTitle.style.margin = '0 0 9px';
    sectionTitle.style.fontSize = '18px';
    sectionTitle.style.color = '#991b1b';
    sectionBox.appendChild(sectionTitle);

    if (section.meta) {
      const meta = document.createElement('p');
      meta.textContent = section.meta;
      meta.style.margin = '0 0 8px';
      meta.style.color = '#4b5563';
      sectionBox.appendChild(meta);
    }

    const table = document.createElement('table');
    table.style.width = '100%';
    table.style.borderCollapse = 'collapse';
    table.style.tableLayout = 'fixed';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const head of section.headers) {
      const th = document.createElement('th');
      th.textContent = head;
      th.style.border = '1px solid #fecaca';
      th.style.padding = '8px';
      th.style.background = '#fef2f2';
      th.style.color = '#7f1d1d';
      th.style.fontWeight = '800';
      th.style.fontSize = '13px';
      th.style.wordBreak = 'break-word';
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    if (section.rows.length === 0) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = section.headers.length;
      cell.textContent = 'لا توجد بيانات.';
      cell.style.border = '1px solid #e5e7eb';
      cell.style.padding = '10px';
      cell.style.background = '#f9fafb';
      row.appendChild(cell);
      tbody.appendChild(row);
    } else {
      for (const rowData of section.rows) {
        const row = document.createElement('tr');
        for (const value of rowData) {
          const td = document.createElement('td');
          td.textContent = String(value ?? '');
          td.style.border = '1px solid #e5e7eb';
          td.style.padding = '8px';
          td.style.fontSize = '13px';
          td.style.wordBreak = 'break-word';
          td.style.background = '#ffffff';
          row.appendChild(td);
        }
        tbody.appendChild(row);
      }
    }

    table.appendChild(tbody);
    sectionBox.appendChild(table);
    root.appendChild(sectionBox);
  }

  return root;
}

function chunkRows(rows, chunkSize) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return [[]];
  }

  const chunks = [];
  for (let index = 0; index < rows.length; index += chunkSize) {
    chunks.push(rows.slice(index, index + chunkSize));
  }
  return chunks;
}

function normalizeReportPages(sections = []) {
  const pages = [];

  function estimateChunkSize(section) {
    const headersCount = Array.isArray(section?.headers) ? section.headers.length : 0;
    const rows = Array.isArray(section?.rows) ? section.rows : [];
    const titleLength = String(section?.title || '').length;
    const metaLength = String(section?.meta || '').length;

    let chunkSize = headersCount >= 5 ? 18 : 24;
    let maxCellLength = 0;

    for (const row of rows) {
      for (const cell of row) {
        const text = String(cell ?? '').trim();
        if (text.length > maxCellLength) {
          maxCellLength = text.length;
        }
      }
    }

    if (maxCellLength > 70) {
      chunkSize -= 6;
    } else if (maxCellLength > 45) {
      chunkSize -= 4;
    } else if (maxCellLength > 28) {
      chunkSize -= 2;
    }

    if (titleLength + metaLength > 90) {
      chunkSize -= 1;
    }

    if (String(section?.title || '').includes('ملخص')) {
      chunkSize += 4;
    }

    return Math.max(10, Math.min(28, chunkSize));
  }

  for (const section of sections) {
    const chunkSize = estimateChunkSize(section);
    const chunks = chunkRows(section.rows, chunkSize);

    if (chunks.length === 1) {
      pages.push({
        ...section,
        rows: chunks[0]
      });
      continue;
    }

    chunks.forEach((rowsChunk, chunkIndex) => {
      pages.push({
        ...section,
        title: `${section.title} (${chunkIndex + 1}/${chunks.length})`,
        rows: rowsChunk
      });
    });
  }

  return pages;
}

async function captureReportPage(title, subtitleLines, section, includeBrandHeader = false) {
  const pageNode = createReportNode({
    title,
    subtitleLines,
    sections: [section],
    includeBrandHeader
  });

  document.body.appendChild(pageNode);
  await document.fonts.ready;

  const images = Array.from(pageNode.querySelectorAll('img'));
  await Promise.all(
    images.map(
      (img) =>
        new Promise((resolve) => {
          if (img.complete) {
            resolve();
            return;
          }
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
        })
    )
  );

  try {
    return await html2canvas(pageNode, {
      // Lower raster scale to reduce PDF size while preserving readability.
      scale: 1.35,
      useCORS: true,
      backgroundColor: '#ffffff'
    });
  } finally {
    pageNode.remove();
  }
}

async function exportReportAsPdf({ title, subtitleLines = [], sections = [] }, fileName) {
  const normalizedPages = normalizeReportPages(sections);
  const pdf = new jsPDF({
    orientation: 'p',
    unit: 'mm',
    format: 'a4',
    compress: true,
    precision: 2
  });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const imageWidth = pageWidth - 12;
  const imageX = 6;
  const imageY = 6;

  for (let pageIndex = 0; pageIndex < normalizedPages.length; pageIndex += 1) {
    const section = normalizedPages[pageIndex];
    const canvas = await captureReportPage(title, subtitleLines, section, pageIndex === 0);
    const imageData = canvas.toDataURL('image/jpeg', 0.72);
    const maxImageHeight = pageHeight - 12;
    const imageHeight = Math.min((canvas.height * imageWidth) / canvas.width, maxImageHeight);

    if (pageIndex > 0) {
      pdf.addPage();
    }

    pdf.addImage(imageData, 'JPEG', imageX, imageY, imageWidth, imageHeight, undefined, 'FAST');
  }

  const totalPages = pdf.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    pdf.setPage(page);
    pdf.setFontSize(9);
    pdf.text(`صفحة ${page} من ${totalPages}`, pageWidth - 8, pageHeight - 4, { align: 'right' });
  }

  pdf.save(fileName);
}

function getDefaultScheduleForm(type) {
  return {
    busName: '',
    routeName: '',
    departureTime: '',
    bookingStartTime: type === 'early' ? '07:00' : '18:00',
    bookingEndTime: type === 'early' ? '10:00' : '23:30',
    bookingStartOffsetDays: type === 'early' ? 0 : -1,
    bookingEndOffsetDays: 0,
    activeDays: ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'],
    validFrom: '',
    validTo: '',
    capacity: ''
  };
}

function toDateTimeInputValue(dateValue) {
  if (!dateValue) {
    return '';
  }

  const dateObj = new Date(dateValue);
  if (Number.isNaN(dateObj.getTime())) {
    return '';
  }

  const pad = (value) => String(value).padStart(2, '0');
  const year = dateObj.getFullYear();
  const month = pad(dateObj.getMonth() + 1);
  const day = pad(dateObj.getDate());
  const hour = pad(dateObj.getHours());
  const minute = pad(dateObj.getMinutes());

  return `${year}-${month}-${day}T${hour}:${minute}`;
}

async function exportDayPdf(
  selectedRoute,
  selectedDay,
  {
    isMixedRoute = false,
    getGenderForDay,
    getNoteForDay,
    weekLabel = 'الأسبوع الحالي',
    weekRange = 'غير محدد'
  } = {}
) {
  if (!selectedRoute || !selectedDay) {
    return;
  }

  const routeCode = selectedRoute.routeCode || 'route';

  if (isMixedRoute && typeof getGenderForDay === 'function') {
    const maleRows = [];
    const femaleRows = [];

    for (const student of selectedDay.students) {
      const studentGender = getGenderForDay(student, selectedDay.dayName);
      const row = [
        student.studentId || '',
        student.fullName || '',
        student.phoneNumber || '',
        typeof getNoteForDay === 'function' ? getNoteForDay(student, selectedDay.dayName) : ''
      ];

      if (studentGender === 'male') {
        maleRows.push(row);
      } else if (studentGender === 'female') {
        femaleRows.push(row);
      }
    }

    const withIndex = (list) => list.map((row, index) => [index + 1, ...row]);
    const genderReports = [
      { key: 'male', title: 'شباب', rows: withIndex(maleRows) },
      { key: 'female', title: 'بنات', rows: withIndex(femaleRows) }
    ];

    for (const report of genderReports) {
      const reportData = {
        title: `تقرير حضور - اليوم المحدد (${report.title})`,
        subtitleLines: [
          `الخط: ${selectedRoute.routeName} (${selectedRoute.routeCode})`,
          `اليوم: ${selectedDay.dayName}`,
          `الأسبوع: ${weekLabel || 'الأسبوع الحالي'}`,
          `الفترة: ${weekRange || 'غير محدد'}`
        ],
        sections: [
          {
            title: `${report.title} (${report.rows.length})`,
            headers: ['م', 'الرقم الجامعي', 'الاسم', 'الهاتف', 'ملاحظات'],
            rows: report.rows
          }
        ]
      };

      await exportReportAsPdf(reportData, `attendance_${routeCode}_${selectedDay.dayName}_${report.key}.pdf`);
    }

    return;
  }

  const rows = selectedDay.students.map((student, index) => [
    index + 1,
    student.studentId || '',
    student.fullName || '',
    student.phoneNumber || '',
    typeof getNoteForDay === 'function' ? getNoteForDay(student, selectedDay.dayName) : ''
  ]);
  const reportData = {
    title: 'تقرير حضور - اليوم المحدد',
    subtitleLines: [
      `الخط: ${selectedRoute.routeName} (${selectedRoute.routeCode})`,
      `اليوم: ${selectedDay.dayName}`,
      `الأسبوع: ${weekLabel || 'الأسبوع الحالي'}`,
      `الفترة: ${weekRange || 'غير محدد'}`
    ],
    sections: [
      {
        title: `الطلبة المسجلين (${rows.length})`,
        headers: ['م', 'الرقم الجامعي', 'الاسم', 'الهاتف', 'ملاحظات'],
        rows
      }
    ]
  };

  await exportReportAsPdf(reportData, `attendance_${routeCode}_${selectedDay.dayName}.pdf`);
}

async function exportWeekPdf(
  selectedRoute,
  daysSummary,
  {
    isMixedRoute = false,
    getGenderForDay,
    getNoteForDay,
    weekLabel = 'الأسبوع الحالي',
    weekRange = 'غير محدد'
  } = {}
) {
  if (!selectedRoute) {
    return;
  }
  const routeCode = selectedRoute.routeCode || 'route';

  if (isMixedRoute && typeof getGenderForDay === 'function') {
    const genderReports = [
      { key: 'male', title: 'شباب' },
      { key: 'female', title: 'بنات' }
    ];

    for (const report of genderReports) {
      const summaryRows = daysSummary.map((day, index) => {
        let count = 0;
        for (const student of day.students) {
          if (getGenderForDay(student, day.dayName) === report.key) {
            count += 1;
          }
        }
        return [index + 1, day.dayName, count];
      });

      const detailSections = daysSummary.map((dayItem) => {
        const rows = dayItem.students
          .filter((student) => getGenderForDay(student, dayItem.dayName) === report.key)
          .map((student, index) => [
            index + 1,
            student.studentId || '',
            student.fullName || '',
            student.phoneNumber || '',
            typeof getNoteForDay === 'function' ? getNoteForDay(student, dayItem.dayName) : ''
          ]);

        return {
          title: `اليوم: ${dayItem.dayName}`,
          meta: `عدد الطلبة: ${rows.length}`,
          headers: ['م', 'الرقم الجامعي', 'الاسم', 'الهاتف', 'ملاحظات'],
          rows
        };
      });

      const reportData = {
        title: `تقرير حضور - الأسبوع بالكامل (${report.title})`,
        subtitleLines: [
          `الخط: ${selectedRoute.routeName} (${selectedRoute.routeCode})`,
          `الأسبوع: ${weekLabel || 'الأسبوع الحالي'}`,
          `الفترة: ${weekRange || 'غير محدد'}`
        ],
        sections: [
          {
            title: 'ملخص الأسبوع',
            headers: ['م', 'اليوم', 'عدد الطلبة'],
            rows: summaryRows
          },
          ...detailSections
        ]
      };

      await exportReportAsPdf(reportData, `attendance_week_${routeCode}_${report.key}.pdf`);
    }

    return;
  }

  const summaryRows = daysSummary.map((day, index) => [index + 1, day.dayName, day.studentCount]);
  const detailSections = daysSummary.map((dayItem) => ({
    title: `اليوم: ${dayItem.dayName}`,
    meta: `عدد الطلبة: ${dayItem.studentCount}`,
    headers: ['م', 'الرقم الجامعي', 'الاسم', 'الهاتف', 'ملاحظات'],
    rows: dayItem.students.map((student, index) => [
      index + 1,
      student.studentId || '',
      student.fullName || '',
      student.phoneNumber || '',
      typeof getNoteForDay === 'function' ? getNoteForDay(student, dayItem.dayName) : ''
    ])
  }));

  const reportData = {
    title: 'تقرير حضور - الأسبوع بالكامل',
    subtitleLines: [
      `الخط: ${selectedRoute.routeName} (${selectedRoute.routeCode})`,
      `الأسبوع: ${weekLabel || 'الأسبوع الحالي'}`,
      `الفترة: ${weekRange || 'غير محدد'}`
    ],
    sections: [
      {
        title: 'ملخص الأسبوع',
        headers: ['م', 'اليوم', 'عدد الطلبة'],
        rows: summaryRows
      },
      ...detailSections
    ]
  };

  await exportReportAsPdf(reportData, `attendance_week_${routeCode}.pdf`);
}

function AdminDashboardPage({ onBack, onLogout }) {
  const ADMIN_DASHBOARD_CACHE_KEY = 'obus.admin.dashboard.cache.v1';
  const MANUAL_REFRESH_ONLY = true;
  const [activePage, setActivePage] = useState('attendance');
  const [lastRefreshAtByPage, setLastRefreshAtByPage] = useState({});
  const TARGET_SUBSCRIPTION_TYPES = ['أسبوعي', 'الانتقالات الداخلية + الأسبوعية', 'الانتقالات الداخلية'];
  const MISSING_TARGET_SUBSCRIPTION_TYPES = ['يومي', 'أسبوعي', 'الانتقالات الداخلية + الأسبوعية', 'الانتقالات الداخلية'];
  const MISSING_SUBSCRIPTION_ORDER = ['يومي', 'الانتقالات الداخلية + الأسبوعية', 'أسبوعي', 'الانتقالات الداخلية'];
  const SUBMITTED_SUBSCRIPTION_ORDER = ['الانتقالات الداخلية + الأسبوعية', 'أسبوعي', 'الانتقالات الداخلية'];

  const [routeSummary, setRouteSummary] = useState([]);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceError, setAttendanceError] = useState('');
  const [attendanceExportLoading, setAttendanceExportLoading] = useState(false);
  const [attendanceExportError, setAttendanceExportError] = useState('');
  const [generalAnalyticsExportLoading, setGeneralAnalyticsExportLoading] = useState(false);
  const [generalAnalyticsExportError, setGeneralAnalyticsExportError] = useState('');
  const [subscriptionExportLoading, setSubscriptionExportLoading] = useState(false);
  const [subscriptionExportError, setSubscriptionExportError] = useState('');
  const [subscriptionExportMode, setSubscriptionExportMode] = useState('');
  const [subscriptionExportModalOpen, setSubscriptionExportModalOpen] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [routeMissingPdfLoading, setRouteMissingPdfLoading] = useState(false);
  const [routeMissingPdfError, setRouteMissingPdfError] = useState('');
  const [selectedRouteKey, setSelectedRouteKey] = useState('');
  const [selectedDayName, setSelectedDayName] = useState('');
  const [attendanceModalOpen, setAttendanceModalOpen] = useState(false);
  const [subscriptionStudents, setSubscriptionStudents] = useState([]);
  const [subscriptionStudentsLoading, setSubscriptionStudentsLoading] = useState(false);
  const [subscriptionStudentsError, setSubscriptionStudentsError] = useState('');
  const [snapshotRefreshLoading, setSnapshotRefreshLoading] = useState(false);
  const [snapshotRefreshMessage, setSnapshotRefreshMessage] = useState('');
  const [snapshotRefreshError, setSnapshotRefreshError] = useState('');
  const [snapshotGeneratedAt, setSnapshotGeneratedAt] = useState('');
  const [supervisorAttendanceRecords, setSupervisorAttendanceRecords] = useState([]);
  const [supervisorAttendanceSummary, setSupervisorAttendanceSummary] = useState({
    serviceDate: '',
    total: 0,
    byType: { going: 0, return: 0, early_bus: 0, late_bus: 0 }
  });
  const [subscriptionDetailsMode, setSubscriptionDetailsMode] = useState('');
  const [subscriptionDetailsTab, setSubscriptionDetailsTab] = useState(MISSING_SUBSCRIPTION_ORDER[0]);
  const [selectedSupervisorGroup, setSelectedSupervisorGroup] = useState(null);
  const [supervisorExportLoading, setSupervisorExportLoading] = useState(false);
  const [supervisorExportError, setSupervisorExportError] = useState('');

  function getSubscriptionOrderByMode(mode) {
    return mode === 'missing' ? MISSING_SUBSCRIPTION_ORDER : SUBMITTED_SUBSCRIPTION_ORDER;
  }

  const [earlySchedules, setEarlySchedules] = useState([]);
  const [lateSchedules, setLateSchedules] = useState([]);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState('');

  const [earlyForm, setEarlyForm] = useState(getDefaultScheduleForm('early'));
  const [lateForm, setLateForm] = useState(getDefaultScheduleForm('late'));

  const [scheduleSubmitLoading, setScheduleSubmitLoading] = useState(false);
  const [scheduleSubmitError, setScheduleSubmitError] = useState('');
  const [scheduleSubmitMessage, setScheduleSubmitMessage] = useState('');

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState(null);
  const [editForm, setEditForm] = useState(getDefaultScheduleForm('early'));
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState('');

  const [bookingDate, setBookingDate] = useState(new Date().toISOString().slice(0, 10));
  const [bookingLoading, setBookingLoading] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [bookingInsights, setBookingInsights] = useState({ schedules: [], totalSchedules: 0, totalBooked: 0, totalAvailable: 0 });
  const [selectedBookingSchedule, setSelectedBookingSchedule] = useState(null);
  const [bookingStudentsModalOpen, setBookingStudentsModalOpen] = useState(false);
  const [bookingPdfLoading, setBookingPdfLoading] = useState(false);
  const [bookingPdfError, setBookingPdfError] = useState('');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  const [weeklyForm, setWeeklyForm] = useState({
    weekLabel: '',
    startDate: '',
    endDate: '',
    closesAt: '',
    openDays: [...WEEK_DAYS],
    mixedRouteCodes: [],
    isOpen: true
  });
  const [routeOptions, setRouteOptions] = useState([]);
  const [weeklyLoading, setWeeklyLoading] = useState(false);
  const [weeklyError, setWeeklyError] = useState('');
  const [weeklyMessage, setWeeklyMessage] = useState('');
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [settingsMessage, setSettingsMessage] = useState('');
  const [manualWeekKey, setManualWeekKey] = useState('');
  const [keepLatestWeeks, setKeepLatestWeeks] = useState('0');
  const [bookingControlForm, setBookingControlForm] = useState({
    earlyEnabled: true,
    lateEnabled: true,
    autoCleanupOldBookings: true
  });

  function persistAdminDashboardCache() {
    if (typeof window === 'undefined') {
      return;
    }

    const payload = {
      routeSummary,
      subscriptionStudents,
      routeOptions,
      snapshotGeneratedAt,
      supervisorAttendanceRecords,
      supervisorAttendanceSummary,
      earlySchedules,
      lateSchedules,
      bookingDate,
      bookingInsights,
      bookingControlForm,
      weeklyForm,
      savedAt: new Date().toISOString()
    };

    try {
      window.localStorage.setItem(ADMIN_DASHBOARD_CACHE_KEY, JSON.stringify(payload));
    } catch (_error) {
      // Ignore cache write failures to avoid breaking admin actions.
    }
  }

  function handleLoadAdminDashboardCache() {
    if (typeof window === 'undefined') {
      return false;
    }

    try {
      const raw = window.localStorage.getItem(ADMIN_DASHBOARD_CACHE_KEY);
      if (!raw) {
        return false;
      }

      const payload = JSON.parse(raw);
      if (!payload || typeof payload !== 'object') {
        return false;
      }

      if (Array.isArray(payload.routeSummary)) {
        setRouteSummary(payload.routeSummary);
      }

      if (Array.isArray(payload.subscriptionStudents)) {
        setSubscriptionStudents(payload.subscriptionStudents);
      }

      if (Array.isArray(payload.routeOptions)) {
        setRouteOptions(payload.routeOptions);
      }

      if (typeof payload.snapshotGeneratedAt === 'string') {
        setSnapshotGeneratedAt(payload.snapshotGeneratedAt);
      }

      if (Array.isArray(payload.supervisorAttendanceRecords)) {
        setSupervisorAttendanceRecords(payload.supervisorAttendanceRecords);
      }

      if (payload.supervisorAttendanceSummary && typeof payload.supervisorAttendanceSummary === 'object') {
        setSupervisorAttendanceSummary((previous) => ({
          ...previous,
          ...payload.supervisorAttendanceSummary,
          byType: {
            ...previous.byType,
            ...(payload.supervisorAttendanceSummary.byType && typeof payload.supervisorAttendanceSummary.byType === 'object'
              ? payload.supervisorAttendanceSummary.byType
              : {})
          }
        }));
      }

      if (Array.isArray(payload.earlySchedules)) {
        setEarlySchedules(payload.earlySchedules);
      }

      if (Array.isArray(payload.lateSchedules)) {
        setLateSchedules(payload.lateSchedules);
      }

      if (typeof payload.bookingDate === 'string' && payload.bookingDate) {
        setBookingDate(payload.bookingDate);
      }

      if (payload.bookingInsights && typeof payload.bookingInsights === 'object') {
        setBookingInsights(payload.bookingInsights);
      }

      if (payload.bookingControlForm && typeof payload.bookingControlForm === 'object') {
        setBookingControlForm((previous) => ({
          ...previous,
          ...payload.bookingControlForm
        }));
      }

      if (payload.weeklyForm && typeof payload.weeklyForm === 'object') {
        setWeeklyForm((previous) => ({
          ...previous,
          ...payload.weeklyForm
        }));
      }

      return true;
    } catch (_error) {
      return false;
    }
  }

  function markPageRefreshed(pageKey) {
    const key = String(pageKey || '').trim();
    if (!key) {
      return;
    }

    const now = new Date().toISOString();
    setLastRefreshAtByPage((previous) => ({
      ...previous,
      [key]: now
    }));
  }

  function formatLastRefresh(value) {
    if (!value) {
      return 'لم يتم التحديث بعد';
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return 'لم يتم التحديث بعد';
    }

    return date.toLocaleString('ar-EG');
  }

  const activePageLabel = useMemo(() => {
    const found = ADMIN_NAV_ITEMS.find((item) => item.key === activePage);
    return found?.label || 'الصفحة الحالية';
  }, [activePage]);

  const activePageLastRefreshLabel = useMemo(
    () => formatLastRefresh(lastRefreshAtByPage[activePage]),
    [activePage, lastRefreshAtByPage]
  );

  const isBackendDataRefreshing = attendanceLoading || snapshotRefreshLoading || subscriptionStudentsLoading;
  const refreshButtonLabel = isBackendDataRefreshing ? 'جارٍ جلب البيانات...' : 'تحديث البيانات';

  function getRecordTimestampMs(record) {
    const candidateValues = [record?.updatedAt, record?.createdAt];

    for (const value of candidateValues) {
      if (!value) {
        continue;
      }

      if (typeof value.toMillis === 'function') {
        const ms = Number(value.toMillis());
        if (Number.isFinite(ms)) {
          return ms;
        }
      }

      if (typeof value.toDate === 'function') {
        const ms = value.toDate().getTime();
        if (Number.isFinite(ms)) {
          return ms;
        }
      }

      if (typeof value === 'object' && value !== null && Number.isFinite(Number(value.seconds))) {
        const ms = Number(value.seconds) * 1000;
        if (Number.isFinite(ms)) {
          return ms;
        }
      }

      const parsed = new Date(value).getTime();
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }

    return 0;
  }

  function sortNewestFirst(items) {
    return [...(Array.isArray(items) ? items : [])].sort((a, b) => getRecordTimestampMs(b) - getRecordTimestampMs(a));
  }

  function getStudentTimestampMs(student) {
    return getRecordTimestampMs(student);
  }

  function getModalItemTimestampMs(item) {
    return Math.max(
      getRecordTimestampMs(item?.attendanceRecord),
      getStudentTimestampMs(item?.student)
    );
  }

  function sortModalItemsNewestFirst(items) {
    return [...(Array.isArray(items) ? items : [])].sort((left, right) => {
      const byTime = getModalItemTimestampMs(right) - getModalItemTimestampMs(left);
      if (byTime !== 0) {
        return byTime;
      }

      return String(left?.student?.fullName || '').localeCompare(String(right?.student?.fullName || ''), 'ar', {
        sensitivity: 'base'
      });
    });
  }

  const currentWeekKey = useMemo(() => {
    const start = String(weeklyForm.startDate || '').slice(0, 10);
    const end = String(weeklyForm.endDate || '').slice(0, 10);
    if (!start || !end) {
      return '';
    }

    return `${start}_${end}`;
  }, [weeklyForm.startDate, weeklyForm.endDate]);

  function buildRouteSummaryFromSnapshot(students, activityByStudentId) {
    const rows = Array.isArray(students) ? students : [];
    const activity = activityByStudentId && typeof activityByStudentId === 'object' ? activityByStudentId : {};
    const studentsById = new Map();

    for (const student of rows) {
      const studentId = String(student?.studentId || '').trim();
      if (!studentId) {
        continue;
      }

      studentsById.set(studentId, student);
    }

    const routeMap = new Map();

    for (const [studentId, studentActivity] of Object.entries(activity)) {
      const attendance = studentActivity?.attendance;
      if (!attendance) {
        continue;
      }

      const selections = Array.isArray(attendance?.selections) ? attendance.selections : [];
      if (selections.length === 0) {
        continue;
      }

      const student = studentsById.get(String(studentId || '').trim()) || {};
      const fallbackRoute = String(student?.route || attendance?.route || '').trim();
      const fallbackRouteCode = String(student?.routeCode || attendance?.routeCode || '').trim() || '---';
      const fallbackGender = String(attendance?.selectedGender || '').trim().toLowerCase();

      const normalizedSelections = selections
        .map((item) => {
          const dayName = String(item?.dayName || '').trim();
          const route = String(item?.route || fallbackRoute).trim() || 'بدون خط';
          const routeCode = String(item?.routeCode || fallbackRouteCode).trim() || '---';
          const gender = String(item?.gender || fallbackGender).trim().toLowerCase();

          return {
            dayName,
            route,
            routeCode,
            gender
          };
        })
        .filter((item) => item.dayName);

      if (normalizedSelections.length === 0) {
        continue;
      }

      const baseRecord = {
        studentId: String(student?.studentId || studentId || '').trim(),
        fullName: String(student?.fullName || '').trim(),
        phoneNumber: String(student?.phoneNumber || '').trim(),
        program: String(student?.program || '').trim(),
        route: fallbackRoute || 'بدون خط',
        routeCode: fallbackRouteCode,
        subscriptionType: String(student?.subscriptionType || '').trim(),
        weekKey: String(attendance?.weekKey || '').trim(),
        weekLabel: String(attendance?.weekLabel || '').trim(),
        selectedDays: normalizedSelections.map((item) => item.dayName),
        daySelections: normalizedSelections,
        selectedGender: String(attendance?.selectedGender || '').trim().toLowerCase(),
        updatedAt: Number.isFinite(Number(attendance?.timestampMs))
          ? new Date(Number(attendance.timestampMs)).toISOString()
          : ''
      };

      const routeSeenByStudent = new Set();
      for (const selection of normalizedSelections) {
        const routeName = String(selection.route || baseRecord.route || 'بدون خط').trim() || 'بدون خط';
        const routeCode = String(selection.routeCode || baseRecord.routeCode || '---').trim() || '---';
        const routeKey = `${routeName}__${routeCode}`;

        if (!routeMap.has(routeKey)) {
          routeMap.set(routeKey, {
            routeKey,
            routeName,
            routeCode,
            studentSet: new Set(),
            records: []
          });
        }

        const routeBucket = routeMap.get(routeKey);
        routeBucket.studentSet.add(baseRecord.studentId || `${baseRecord.fullName}_${studentId}`);

        if (!routeSeenByStudent.has(routeKey)) {
          routeBucket.records.push(baseRecord);
          routeSeenByStudent.add(routeKey);
        }
      }
    }

    const summary = Array.from(routeMap.values()).map((item) => ({
      routeKey: item.routeKey,
      routeName: item.routeName,
      routeCode: item.routeCode,
      studentCount: item.studentSet.size,
      records: item.records
    }));

    summary.sort((left, right) => Number(right.studentCount || 0) - Number(left.studentCount || 0));
    return summary;
  }

  function markAllPagesRefreshed() {
    const now = new Date().toISOString();
    setLastRefreshAtByPage((previous) => {
      const next = { ...previous };
      for (const item of ADMIN_NAV_ITEMS) {
        next[item.key] = now;
      }
      return next;
    });
  }

  async function refreshAttendanceInsightsView({ forceRefresh = false } = {}) {
    const summary = await fetchAttendanceInsights({ forceRefresh });
    setRouteSummary(summary);
    setSelectedRouteKey('');
    setSelectedDayName('');
    setAttendanceModalOpen(false);
  }

  async function loadAdminDataSnapshot({ forceRefresh = false } = {}) {
    try {
      setSubscriptionStudentsLoading(true);
      setSubscriptionStudentsError('');
      setSnapshotRefreshError('');

      if (forceRefresh) {
        await refreshBackendDataSnapshot({ serviceDate: bookingDate });
      }

      const snapshot = await fetchBackendDataSnapshot({ serviceDate: bookingDate });
      const students = Array.isArray(snapshot?.students) ? snapshot.students : [];
      const routes = Array.isArray(snapshot?.routes) ? snapshot.routes : [];
      const adminDashboard = snapshot?.adminDashboard && typeof snapshot.adminDashboard === 'object'
        ? snapshot.adminDashboard
        : null;
      const routeSummaryFromSnapshot = buildRouteSummaryFromSnapshot(students, snapshot?.activityByStudentId);

      setSubscriptionStudents(students);
      setRouteSummary(routeSummaryFromSnapshot);
      setSelectedRouteKey('');
      setSelectedDayName('');
      setAttendanceModalOpen(false);
      if (routes.length > 0) {
        setRouteOptions(routes);
      }

      if (adminDashboard) {
        if (Array.isArray(adminDashboard.earlySchedules)) {
          setEarlySchedules(adminDashboard.earlySchedules);
        }

        if (Array.isArray(adminDashboard.lateSchedules)) {
          setLateSchedules(adminDashboard.lateSchedules);
        }

        if (adminDashboard.bookingInsights && typeof adminDashboard.bookingInsights === 'object') {
          setBookingInsights(adminDashboard.bookingInsights);
          setSelectedBookingSchedule(null);
          setBookingStudentsModalOpen(false);
        }

        if (adminDashboard.supervisorAttendance && typeof adminDashboard.supervisorAttendance === 'object') {
          const logs = Array.isArray(adminDashboard.supervisorAttendance.records)
            ? adminDashboard.supervisorAttendance.records
            : [];
          setSupervisorAttendanceRecords(logs);
          setSupervisorAttendanceSummary({
            serviceDate: String(adminDashboard.supervisorAttendance.serviceDate || bookingDate),
            total: Number(adminDashboard.supervisorAttendance.total || logs.length || 0),
            byType: {
              going: Number(adminDashboard.supervisorAttendance.byType?.going || 0),
              return: Number(adminDashboard.supervisorAttendance.byType?.return || 0),
              early_bus: Number(adminDashboard.supervisorAttendance.byType?.early_bus || 0),
              late_bus: Number(adminDashboard.supervisorAttendance.byType?.late_bus || 0)
            }
          });
        } else {
          setSupervisorAttendanceRecords([]);
          setSupervisorAttendanceSummary({
            serviceDate: bookingDate,
            total: 0,
            byType: { going: 0, return: 0, early_bus: 0, late_bus: 0 }
          });
        }

        if (adminDashboard.bookingControl && typeof adminDashboard.bookingControl === 'object') {
          setBookingControlForm((previous) => ({
            ...previous,
            earlyEnabled: adminDashboard.bookingControl.earlyEnabled !== false,
            lateEnabled: adminDashboard.bookingControl.lateEnabled !== false,
            autoCleanupOldBookings: adminDashboard.bookingControl.autoCleanupOldBookings !== false
          }));
        }

        if (adminDashboard.weeklyWindow && typeof adminDashboard.weeklyWindow === 'object') {
          const weeklyWindow = adminDashboard.weeklyWindow;
          setWeeklyForm((previous) => ({
            ...previous,
            weekLabel: weeklyWindow.weekLabel || '',
            startDate: weeklyWindow.startDate || '',
            endDate: weeklyWindow.endDate || '',
            closesAt: toDateTimeInputValue(weeklyWindow.closesAt),
            openDays: Array.isArray(weeklyWindow.openDays) && weeklyWindow.openDays.length > 0
              ? weeklyWindow.openDays
              : [...WEEK_DAYS],
            mixedRouteCodes: Array.isArray(weeklyWindow.mixedRouteCodes) ? weeklyWindow.mixedRouteCodes : [],
            isOpen: weeklyWindow.isOpen !== false
          }));
        }
      }

      setSnapshotGeneratedAt(String(snapshot?.generatedAt || ''));
      publishSnapshotSync({
        generatedAt: String(snapshot?.generatedAt || ''),
        source: forceRefresh ? 'backend-refresh' : 'backend-fetch'
      });

      if (forceRefresh) {
        setSnapshotRefreshMessage('✅ تم تحديث البيانات المركزية بنجاح.');
      }
    } catch (_error) {
      setSubscriptionStudents([]);
      setSubscriptionStudentsError('تعذر تحميل البيانات المركزية للطلبة.');

      if (forceRefresh) {
        setSnapshotRefreshError('تعذر تحديث البيانات المركزية من الباك اند.');
      }

      throw _error;
    } finally {
      setSubscriptionStudentsLoading(false);
    }
  }

  async function handleRefreshAllDashboardData({ forceBackendSnapshotRefresh = false } = {}) {
    let wasSuccessful = false;

    try {
      setAttendanceLoading(true);
      setAttendanceError('');
      setSnapshotRefreshLoading(true);
      setSnapshotRefreshMessage('');
      setSnapshotRefreshError('');

      await loadAdminDataSnapshot({ forceRefresh: forceBackendSnapshotRefresh });
      wasSuccessful = true;
    } catch (_error) {
      setAttendanceError('تعذر تحديث بيانات اللوحة بالكامل. حاول مرة أخرى.');
    } finally {
      setAttendanceLoading(false);
      setSnapshotRefreshLoading(false);
    }

    if (wasSuccessful) {
      markAllPagesRefreshed();
      persistAdminDashboardCache();
    }

    return wasSuccessful;
  }

  async function refreshSchedules() {
    const [early, late] = await Promise.all([
      fetchSchedulesByType({ bookingType: 'early' }),
      fetchSchedulesByType({ bookingType: 'late' })
    ]);
    setEarlySchedules(early);
    setLateSchedules(late);
  }

  async function loadBookingControlFormFromSource({ forceRefresh = false } = {}) {
    const config = await fetchBookingControlConfig({ forceRefresh });
    if (!config) {
      return;
    }

    setBookingControlForm({
      earlyEnabled: config.earlyEnabled !== false,
      lateEnabled: config.lateEnabled !== false,
      autoCleanupOldBookings: config.autoCleanupOldBookings !== false
    });
  }

  async function loadWeeklyConfigFromSource({ forceRefresh = false } = {}) {
    const config = await fetchWeeklyWindowConfig({ forceRefresh });
    if (!config) {
      return;
    }

    setWeeklyForm({
      weekLabel: config.weekLabel || '',
      startDate: config.startDate || '',
      endDate: config.endDate || '',
      closesAt: toDateTimeInputValue(config.closesAt),
      openDays: Array.isArray(config.openDays) && config.openDays.length > 0 ? config.openDays : [...WEEK_DAYS],
      mixedRouteCodes: Array.isArray(config.mixedRouteCodes) ? config.mixedRouteCodes : [],
      isOpen: Boolean(config.isOpen)
    });
  }

  async function loadBookingsInsightsFromSource() {
    const insights = await fetchBusBookingInsights(bookingDate);
    setBookingInsights(insights);
    setSelectedBookingSchedule(null);
    setBookingStudentsModalOpen(false);
  }

  async function handleManualRefreshCurrentPage() {
    await handleRefreshAllDashboardData({ forceBackendSnapshotRefresh: false });
  }

  async function handleForceBackendRefresh() {
    await handleRefreshAllDashboardData({ forceBackendSnapshotRefresh: true });
  }

  useEffect(() => {
    let isMounted = true;

    if (MANUAL_REFRESH_ONLY) {
      if (isMounted) {
        handleLoadAdminDashboardCache();
      }
      return () => {
        isMounted = false;
      };
    }

    async function loadBootstrapData() {
      try {
        await loadAdminDataSnapshot();
      } catch (_error) {
        if (isMounted) {
          setSubscriptionStudentsError('تعذر تحميل بيانات اشتراكات الطلبة للحصر.');
        }
      }
    }

    loadBootstrapData();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    if (MANUAL_REFRESH_ONLY) {
      return () => {
        isMounted = false;
      };
    }

    async function loadBookingControlConfig() {
      try {
        const config = await fetchBookingControlConfig();
        if (!isMounted || !config) {
          return;
        }

        setBookingControlForm({
          earlyEnabled: config.earlyEnabled !== false,
          lateEnabled: config.lateEnabled !== false,
          autoCleanupOldBookings: config.autoCleanupOldBookings !== false
        });
      } catch (_error) {
        // Keep defaults if reading config fails.
      }
    }

    loadBookingControlConfig();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    if (MANUAL_REFRESH_ONLY) {
      return () => {
        isMounted = false;
      };
    }

    async function loadAttendance() {
      try {
        setAttendanceLoading(true);
        setAttendanceError('');
        const summary = await fetchAttendanceInsights();
        if (isMounted) {
          setRouteSummary(summary);
        }
      } catch (error) {
        if (isMounted) {
          setAttendanceError('تعذر تحميل إحصائيات الحضور.');
        }
      } finally {
        if (isMounted) {
          setAttendanceLoading(false);
        }
      }
    }

    loadAttendance();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    if (MANUAL_REFRESH_ONLY) {
      return () => {
        isMounted = false;
      };
    }

    async function loadSchedules() {
      try {
        setScheduleLoading(true);
        setScheduleError('');
        const [early, late] = await Promise.all([
          fetchSchedulesByType({ bookingType: 'early' }),
          fetchSchedulesByType({ bookingType: 'late' })
        ]);

        if (isMounted) {
          setEarlySchedules(early);
          setLateSchedules(late);
        }
      } catch (error) {
        if (isMounted) {
          setScheduleError('تعذر تحميل الباصات.');
        }
      } finally {
        if (isMounted) {
          setScheduleLoading(false);
        }
      }
    }

    loadSchedules();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    if (MANUAL_REFRESH_ONLY) {
      return () => {
        isMounted = false;
      };
    }

    async function loadBookings() {
      try {
        setBookingLoading(true);
        setBookingError('');
        const insights = await fetchBusBookingInsights(bookingDate);

        if (isMounted) {
          setBookingInsights(insights);
          setSelectedBookingSchedule(null);
          setBookingStudentsModalOpen(false);
        }
      } catch (error) {
        if (isMounted) {
          setBookingError('تعذر تحميل بيانات الحجوزات.');
        }
      } finally {
        if (isMounted) {
          setBookingLoading(false);
        }
      }
    }

    loadBookings();

    return () => {
      isMounted = false;
    };
  }, [bookingDate]);

  useEffect(() => {
    let isMounted = true;

    if (MANUAL_REFRESH_ONLY) {
      return () => {
        isMounted = false;
      };
    }

    async function loadWeeklyConfig() {
      try {
        setWeeklyLoading(true);
        setWeeklyError('');
        const config = await fetchWeeklyWindowConfig();

        if (!isMounted || !config) {
          return;
        }

        setWeeklyForm({
          weekLabel: config.weekLabel || '',
          startDate: config.startDate || '',
          endDate: config.endDate || '',
          closesAt: toDateTimeInputValue(config.closesAt),
          openDays: Array.isArray(config.openDays) && config.openDays.length > 0 ? config.openDays : [...WEEK_DAYS],
          mixedRouteCodes: Array.isArray(config.mixedRouteCodes) ? config.mixedRouteCodes : [],
          isOpen: Boolean(config.isOpen)
        });
      } catch (error) {
        if (isMounted) {
          setWeeklyError('تعذر تحميل إعدادات الأسبوع.');
        }
      } finally {
        if (isMounted) {
          setWeeklyLoading(false);
        }
      }
    }

    loadWeeklyConfig();

    return () => {
      isMounted = false;
    };
  }, []);

  const selectedRoute = useMemo(
    () => routeSummary.find((item) => item.routeKey === selectedRouteKey) || null,
    [routeSummary, selectedRouteKey]
  );

  const daysSummary = useMemo(() => {
    if (!selectedRoute) {
      return [];
    }

    return buildRouteDaysSummary(selectedRoute.records, selectedRoute.routeCode);
  }, [selectedRoute]);

  const selectedDay = useMemo(
    () => daysSummary.find((dayItem) => dayItem.dayName === selectedDayName) || null,
    [daysSummary, selectedDayName]
  );

  const selectedDayStudentsSorted = useMemo(
    () => sortNewestFirst(selectedDay?.students || []),
    [selectedDay]
  );

  const selectedBookingStudentsSorted = useMemo(
    () => sortNewestFirst(selectedBookingSchedule?.bookings || []),
    [selectedBookingSchedule]
  );

  const mixedRouteCodesSet = useMemo(
    () => new Set((Array.isArray(weeklyForm.mixedRouteCodes) ? weeklyForm.mixedRouteCodes : []).map((item) => String(item).trim())),
    [weeklyForm.mixedRouteCodes]
  );

  const orderedStudyDays = useMemo(() => {
    const configuredDays = Array.isArray(weeklyForm.openDays)
      ? Array.from(new Set(weeklyForm.openDays.filter((dayName) => WEEK_DAYS.includes(dayName))))
      : [];

    if (configuredDays.length > 0) {
      return WEEK_DAYS.filter((dayName) => configuredDays.includes(dayName));
    }

    const detectedDays = new Set();
    for (const routeItem of routeSummary) {
      const dayBuckets = buildRouteDaysSummary(routeItem.records, routeItem.routeCode);
      for (const dayItem of dayBuckets) {
        if (Number(dayItem.studentCount || 0) > 0) {
          detectedDays.add(dayItem.dayName);
        }
      }
    }

    return WEEK_DAYS.filter((dayName) => detectedDays.has(dayName));
  }, [weeklyForm.openDays, routeSummary]);

  const sortedRouteSummaryByCode = useMemo(() => {
    const extractCodeNumber = (routeCode) => {
      const matched = String(routeCode || '').match(/\d+/);
      if (!matched) {
        return null;
      }

      const parsed = Number(matched[0]);
      return Number.isFinite(parsed) ? parsed : null;
    };

    return [...routeSummary].sort((left, right) => {
      const leftCode = String(left.routeCode || '').trim();
      const rightCode = String(right.routeCode || '').trim();
      const leftNumber = extractCodeNumber(leftCode);
      const rightNumber = extractCodeNumber(rightCode);

      const leftHasNumber = leftNumber !== null;
      const rightHasNumber = rightNumber !== null;

      if (leftHasNumber && rightHasNumber && leftNumber !== rightNumber) {
        return leftNumber - rightNumber;
      }

      if (leftHasNumber !== rightHasNumber) {
        return leftHasNumber ? -1 : 1;
      }

      const byCode = leftCode.localeCompare(rightCode, 'ar', { numeric: true, sensitivity: 'base' });
      if (byCode !== 0) {
        return byCode;
      }

      return String(left.routeName || '').localeCompare(String(right.routeName || ''), 'ar', {
        numeric: true,
        sensitivity: 'base'
      });
    });
  }, [routeSummary]);

  const selectedRouteIsMixed = Boolean(selectedRoute?.routeCode) && mixedRouteCodesSet.has(String(selectedRoute.routeCode).trim());

  const routeDisplayByCode = useMemo(() => {
    const map = new Map();
    for (const routeItem of routeOptions) {
      const routeCode = String(routeItem?.routeCode || '').trim();
      if (!routeCode) {
        continue;
      }

      const routeName = String(routeItem?.routeName || routeItem?.route || '').trim();
      const routeLabel = formatRouteNameWithCode(routeName, routeCode);
      map.set(routeCode, routeLabel || routeCode);
    }
    return map;
  }, [routeOptions]);

  const supervisorGroupedCards = useMemo(() => {
    const groupedMap = new Map();
    const resolveRouteLabelByCode = (routeCodeValue) => {
      const routeCode = String(routeCodeValue || '').trim();
      if (!routeCode) {
        return '';
      }
      return String(routeDisplayByCode.get(routeCode) || routeCode).trim();
    };

    for (const record of supervisorAttendanceRecords) {
      const supervisorName = String(record?.supervisorName || '').trim() || 'غير معروف';
      const attendanceType = String(record?.attendanceType || '').trim() || 'unknown';
      const targetLabel = getSupervisorAttendanceGroupTarget(record, resolveRouteLabelByCode);
      const groupKey = `${supervisorName}__${attendanceType}__${targetLabel}`;

      if (!groupedMap.has(groupKey)) {
        groupedMap.set(groupKey, {
          key: groupKey,
          supervisorName,
          attendanceType,
          targetLabel,
          records: []
        });
      }

      groupedMap.get(groupKey).records.push(record);
    }

    return Array.from(groupedMap.values())
      .map((group) => ({
        ...group,
        count: group.records.length
      }))
      .sort((first, second) => {
        if (second.count !== first.count) {
          return second.count - first.count;
        }

        return second.supervisorName.localeCompare(first.supervisorName, 'ar');
      });
  }, [supervisorAttendanceRecords, routeDisplayByCode]);

  const totalRegisteredStudents = useMemo(() => {
    const uniqueStudents = new Set();

    for (const routeItem of routeSummary) {
      const records = Array.isArray(routeItem.records) ? routeItem.records : [];
      for (const record of records) {
        uniqueStudents.add(String(record.studentId || ''));
      }
    }

    return uniqueStudents.size;
  }, [routeSummary]);

  const weeklyTargetStudents = useMemo(
    () => subscriptionStudents.filter((student) => TARGET_SUBSCRIPTION_TYPES.includes(String(student?.subscriptionType || '').trim())),
    [subscriptionStudents]
  );

  const missingTargetStudents = useMemo(
    () => subscriptionStudents.filter((student) => MISSING_TARGET_SUBSCRIPTION_TYPES.includes(String(student?.subscriptionType || '').trim())),
    [subscriptionStudents]
  );

  const weeklyAttendanceByStudentId = useMemo(() => {
    const map = new Map();

    for (const routeItem of routeSummary) {
      const records = Array.isArray(routeItem.records) ? routeItem.records : [];
      for (const record of records) {
        const studentId = String(record.studentId || '').trim();
        if (!studentId || map.has(studentId)) {
          continue;
        }

        map.set(studentId, record);
      }
    }

    return map;
  }, [routeSummary]);

  const weeklyTargetWithAttendance = useMemo(
    () => sortModalItemsNewestFirst(weeklyTargetStudents.map((student) => {
      const studentId = String(student.studentId || '').trim();
      return {
        student,
        attendanceRecord: weeklyAttendanceByStudentId.get(studentId) || null
      };
    })),
    [weeklyTargetStudents, weeklyAttendanceByStudentId]
  );

  const weeklyTargetMissing = useMemo(
    () => weeklyTargetWithAttendance.filter((item) => !item.attendanceRecord),
    [weeklyTargetWithAttendance]
  );

  const weeklyTargetSubmitted = useMemo(
    () => weeklyTargetWithAttendance.filter((item) => Boolean(item.attendanceRecord)),
    [weeklyTargetWithAttendance]
  );

  const missingTargetWithAttendance = useMemo(
    () => sortModalItemsNewestFirst(missingTargetStudents.map((student) => {
      const studentId = String(student.studentId || '').trim();
      return {
        student,
        attendanceRecord: weeklyAttendanceByStudentId.get(studentId) || null
      };
    })),
    [missingTargetStudents, weeklyAttendanceByStudentId]
  );

  const missingTargetNotSubmitted = useMemo(
    () => missingTargetWithAttendance.filter((item) => !item.attendanceRecord),
    [missingTargetWithAttendance]
  );

  const missingBySubscriptionType = useMemo(() => {
    const map = new Map(MISSING_SUBSCRIPTION_ORDER.map((type) => [type, []]));

    for (const item of missingTargetNotSubmitted) {
      const type = String(item?.student?.subscriptionType || '').trim();
      if (!map.has(type)) {
        map.set(type, []);
      }

      map.get(type).push(item);
    }

    for (const [type, items] of map.entries()) {
      map.set(type, sortModalItemsNewestFirst(items));
    }

    return map;
  }, [missingTargetNotSubmitted]);

  const submittedBySubscriptionType = useMemo(() => {
    const map = new Map(SUBMITTED_SUBSCRIPTION_ORDER.map((type) => [type, []]));

    for (const item of weeklyTargetSubmitted) {
      const type = String(item?.student?.subscriptionType || '').trim();
      if (!map.has(type)) {
        map.set(type, []);
      }

      map.get(type).push(item);
    }

    for (const [type, items] of map.entries()) {
      map.set(type, sortModalItemsNewestFirst(items));
    }

    return map;
  }, [weeklyTargetSubmitted]);

  function getSubmittedCountForType(subscriptionType) {
    return (submittedBySubscriptionType.get(subscriptionType) || []).length;
  }

  function getMissingCountForType(subscriptionType) {
    return (missingBySubscriptionType.get(subscriptionType) || []).length;
  }

  function openSubscriptionExportSelector(mode) {
    setSubscriptionExportError('');
    setSubscriptionExportMode(mode);
    setSubscriptionExportModalOpen(true);
  }

  function closeSubscriptionExportSelector() {
    setSubscriptionExportModalOpen(false);
    setSubscriptionExportMode('');
    setSubscriptionExportError('');
  }

  function parseFirstNumber(value) {
    const matched = String(value || '').match(/\d+/);
    if (!matched) {
      return null;
    }

    const parsed = Number(matched[0]);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function sortMissingExportItemsByRouteAndStudentId(items) {
    return [...items].sort((left, right) => {
      const leftRouteCode = String(left?.student?.routeCode || '').trim();
      const rightRouteCode = String(right?.student?.routeCode || '').trim();
      const leftRouteNumber = parseFirstNumber(leftRouteCode);
      const rightRouteNumber = parseFirstNumber(rightRouteCode);

      if (leftRouteNumber !== null && rightRouteNumber !== null && leftRouteNumber !== rightRouteNumber) {
        return leftRouteNumber - rightRouteNumber;
      }

      const byRouteCodeText = leftRouteCode.localeCompare(rightRouteCode, 'ar', { sensitivity: 'base', numeric: true });
      if (byRouteCodeText !== 0) {
        return byRouteCodeText;
      }

      const leftStudentIdText = String(left?.student?.studentId || '').trim();
      const rightStudentIdText = String(right?.student?.studentId || '').trim();
      const leftStudentIdNumber = parseFirstNumber(leftStudentIdText);
      const rightStudentIdNumber = parseFirstNumber(rightStudentIdText);

      if (leftStudentIdNumber !== null && rightStudentIdNumber !== null && leftStudentIdNumber !== rightStudentIdNumber) {
        return leftStudentIdNumber - rightStudentIdNumber;
      }

      return leftStudentIdText.localeCompare(rightStudentIdText, 'ar', { sensitivity: 'base', numeric: true });
    });
  }

  async function handleExportSubscriptionTypePdf(subscriptionType) {
    setSubscriptionExportError('');

    if (!subscriptionExportMode) {
      setSubscriptionExportError('اختر نوع بيانات التصدير أولاً.');
      return;
    }

    const isMissingMode = subscriptionExportMode === 'missing';
    const sourceMap = isMissingMode ? missingBySubscriptionType : submittedBySubscriptionType;
    const sourceItems = sourceMap.get(subscriptionType) || [];

    if (sourceItems.length === 0) {
      setSubscriptionExportError(`لا توجد بيانات في فئة ${subscriptionType} للتصدير.`);
      return;
    }

    const exportItems = isMissingMode
      ? sortMissingExportItemsByRouteAndStudentId(sourceItems)
      : sourceItems;

    const rows = exportItems.map((item, index) => {
      const student = item.student || {};
      if (isMissingMode) {
        return [
          index + 1,
          student.fullName || '-',
          student.studentId || '-',
          student.route || '-',
          student.routeCode || '-',
          student.program || '-'
        ];
      }

      const attendanceRecord = item.attendanceRecord;
      const { daysLabel, routesLabel } = getAttendanceDaysAndRoutes(attendanceRecord);

      return [
        index + 1,
        student.fullName || '-',
        student.studentId || '-',
        student.route || '-',
        student.routeCode || '-',
        daysLabel,
        routesLabel
      ];
    });

    const section = {
      title: subscriptionType,
      meta: `عدد الطلاب: ${rows.length}`,
      headers: isMissingMode
        ? ['م', 'الاسم', 'الرقم الجامعي', 'الخط', 'كود الخط', 'البرنامج']
        : ['م', 'الاسم', 'الرقم الجامعي', 'الخط الأساسي', 'كود الخط', 'الأيام', 'الخطوط المسجلة'],
      rows
    };

    const weekLabel = String(weeklyForm.weekLabel || '').trim();
    const weekRange = weeklyForm.startDate && weeklyForm.endDate
      ? `${weeklyForm.startDate} إلى ${weeklyForm.endDate}`
      : 'غير محدد';

    try {
      setSubscriptionExportLoading(true);
      await exportReportAsPdf(
        {
          title: isMissingMode ? 'تقرير غير المسجلين' : 'تقرير المسجلين',
          subtitleLines: [
            `نوع البيانات: ${isMissingMode ? 'غير المسجلين' : 'المسجلون'}`,
            `الفئة: ${subscriptionType}`,
            `الأسبوع: ${weekLabel || 'الأسبوع الحالي'}`,
            `الفترة: ${weekRange}`
          ],
          sections: [section]
        },
        isMissingMode ? `missing_${subscriptionType}.pdf` : `submitted_${subscriptionType}.pdf`
      );
      closeSubscriptionExportSelector();
    } catch (_error) {
      setSubscriptionExportError('تعذر تصدير البيانات للفئة المختارة. حاول مرة أخرى.');
    } finally {
      setSubscriptionExportLoading(false);
    }
  }

  function normalizeDayOrder(days) {
    const uniqueDays = Array.from(new Set((Array.isArray(days) ? days : []).filter(Boolean)));
    return uniqueDays.sort((a, b) => WEEK_DAYS.indexOf(a) - WEEK_DAYS.indexOf(b));
  }

  function getAttendanceDaysAndRoutes(record) {
    const selections = Array.isArray(record?.daySelections) ? record.daySelections : [];
    if (selections.length > 0) {
      const normalized = normalizeDayOrder(selections.map((item) => item?.dayName));
      const lines = normalized.map((dayName) => {
        const daySelection = selections.find((item) => item?.dayName === dayName);
        const routeName = String(daySelection?.route || record?.route || '').trim();
        const routeCode = String(daySelection?.routeCode || record?.routeCode || '').trim();
        const routeLabel = routeName && routeCode ? `${routeName} (${routeCode})` : routeName || routeCode || '---';
        return `${dayName}: ${routeLabel}`;
      });

      return {
        daysLabel: normalized.join(' | ') || '-',
        routesLabel: lines.join(' | ') || '-'
      };
    }

    const selectedDays = normalizeDayOrder(Array.isArray(record?.selectedDays) ? record.selectedDays : []);
    const routeName = String(record?.route || '').trim();
    const routeCode = String(record?.routeCode || '').trim();
    const routeLabel = routeName && routeCode ? `${routeName} (${routeCode})` : routeName || routeCode || '---';

    return {
      daysLabel: selectedDays.join(' | ') || '-',
      routesLabel: routeLabel
    };
  }

  function getRouteGenderCounts(routeItem) {
    const records = Array.isArray(routeItem?.records) ? routeItem.records : [];
    let maleCount = 0;
    let femaleCount = 0;

    for (const record of records) {
      const value = String(record?.selectedGender || '').trim();
      if (value === 'male') {
        maleCount += 1;
      } else if (value === 'female') {
        femaleCount += 1;
      }
    }

    return { maleCount, femaleCount };
  }

  function getRouteMissingStudents(routeItem) {
    if (!routeItem) {
      return [];
    }

    const selectedRouteCode = String(routeItem.routeCode || '').trim();
    const selectedRouteName = String(routeItem.routeName || '').trim();

    const routeStudents = subscriptionStudents.filter((student) => {
      const studentRouteCode = String(student?.routeCode || '').trim();
      const studentRouteName = String(student?.route || '').trim();

      if (selectedRouteCode && studentRouteCode) {
        return studentRouteCode === selectedRouteCode;
      }

      if (!selectedRouteName || !studentRouteName) {
        return false;
      }

      return studentRouteName === selectedRouteName
        || studentRouteName.includes(selectedRouteName)
        || selectedRouteName.includes(studentRouteName);
    });

    const registeredIds = new Set(
      (Array.isArray(routeItem.records) ? routeItem.records : []).map((record) => String(record?.studentId || '').trim())
    );

    return routeStudents
      .filter((student) => !registeredIds.has(String(student?.studentId || '').trim()))
      .sort((a, b) => String(a?.fullName || '').localeCompare(String(b?.fullName || ''), 'ar', { sensitivity: 'base' }));
  }

  async function handleExportRouteMissingPdf() {
    if (!selectedRoute) {
      return;
    }

    setRouteMissingPdfError('');
    const missingStudents = getRouteMissingStudents(selectedRoute);
    if (missingStudents.length === 0) {
      setRouteMissingPdfError('لا يوجد طلبة غير مسجلين في هذا الخط حالياً.');
      return;
    }

    const rows = missingStudents.map((student, index) => [
      index + 1,
      student.fullName || '-',
      student.studentId || '-',
      student.phoneNumber || '-',
      student.subscriptionType || '-',
      student.route || '-',
      student.routeCode || '-',
      student.program || '-'
    ]);

    const routeCode = String(selectedRoute.routeCode || 'route').trim();
    const fileCode = routeCode.replace(/\s+/g, '_');

    try {
      setRouteMissingPdfLoading(true);
      await exportReportAsPdf(
        {
          title: 'تقرير غير المسجلين في الخط',
          subtitleLines: [
            `الخط: ${selectedRoute.routeName || '-'} (${selectedRoute.routeCode || '-'})`,
            `عدد غير المسجلين: ${rows.length}`
          ],
          sections: [
            {
              title: 'الطلبة غير المسجلين',
              headers: ['م', 'الاسم', 'الرقم الجامعي', 'الهاتف', 'نوع الاشتراك', 'الخط', 'الكود', 'البرنامج'],
              rows
            }
          ]
        },
        `route_missing_${fileCode || 'route'}.pdf`
      );
    } catch (_error) {
      setRouteMissingPdfError('تعذر تصدير تقرير غير المسجلين لهذا الخط. حاول مرة أخرى.');
    } finally {
      setRouteMissingPdfLoading(false);
    }
  }

  async function handleExportComprehensiveAttendancePdf() {
    setAttendanceExportError('');

    if (routeSummary.length === 0) {
      setAttendanceExportError('لا توجد بيانات حضور لتصديرها حالياً.');
      return;
    }

    if (orderedStudyDays.length === 0) {
      setAttendanceExportError('لا توجد أيام دراسية متاحة للتصدير في هذا الأسبوع.');
      return;
    }

    const toRouteRow = (routeItem) => {
      const dayBuckets = buildRouteDaysSummary(routeItem.records, routeItem.routeCode);
      const dayCounts = new Map(
        dayBuckets.map((dayItem) => [dayItem.dayName, Number(dayItem.studentCount || 0)])
      );

      const routeName = String(routeItem.routeName || '').trim();
      const routeCode = String(routeItem.routeCode || '').trim();
      const routeLabel = routeName && routeCode
        ? `${routeName} ${routeCode}`
        : routeName || routeCode || '---';

      return [
        routeLabel,
        ...orderedStudyDays.map((dayName) => dayCounts.get(dayName) || 0)
      ];
    };

    const toMixedRouteGenderRows = (routeItem) => {
      const routeName = String(routeItem.routeName || '').trim();
      const routeCode = String(routeItem.routeCode || '').trim();
      const dayGenderMap = new Map();

      const ensureDayBucket = (dayName) => {
        if (!dayGenderMap.has(dayName)) {
          dayGenderMap.set(dayName, {
            male: new Set(),
            female: new Set()
          });
        }

        return dayGenderMap.get(dayName);
      };

      const normalizeGender = (value) => {
        const normalized = String(value || '').trim().toLowerCase();
        if (normalized === 'male') {
          return 'male';
        }

        if (normalized === 'female') {
          return 'female';
        }

        return '';
      };

      const records = Array.isArray(routeItem.records) ? routeItem.records : [];
      for (const record of records) {
        const studentId = String(record.studentId || '').trim();
        if (!studentId) {
          continue;
        }

        const fallbackGender = normalizeGender(record?.selectedGender);
        const daySelections = Array.isArray(record?.daySelections) ? record.daySelections : [];

        if (daySelections.length > 0) {
          for (const selection of daySelections) {
            const dayName = String(selection?.dayName || '').trim();
            if (!orderedStudyDays.includes(dayName)) {
              continue;
            }

            const gender = normalizeGender(selection?.gender) || fallbackGender;
            if (!gender) {
              continue;
            }

            const dayBucket = ensureDayBucket(dayName);
            dayBucket[gender].add(studentId);
          }
          continue;
        }

        const selectedDays = Array.isArray(record?.selectedDays) ? record.selectedDays : [];
        for (const dayName of selectedDays) {
          if (!orderedStudyDays.includes(dayName) || !fallbackGender) {
            continue;
          }

          const dayBucket = ensureDayBucket(dayName);
          dayBucket[fallbackGender].add(studentId);
        }
      }

      const maleLabel = [routeName, 'شباب', routeCode].filter(Boolean).join(' ');
      const femaleLabel = [routeName, 'بنات', routeCode].filter(Boolean).join(' ');

      const maleRow = [
        maleLabel || 'شباب',
        ...orderedStudyDays.map((dayName) => {
          const bucket = dayGenderMap.get(dayName);
          return bucket ? bucket.male.size : 0;
        })
      ];

      const femaleRow = [
        femaleLabel || 'بنات',
        ...orderedStudyDays.map((dayName) => {
          const bucket = dayGenderMap.get(dayName);
          return bucket ? bucket.female.size : 0;
        })
      ];

      return [maleRow, femaleRow];
    };

    const headers = ['الخط', ...orderedStudyDays];
    const tableRows = [];

    for (const routeItem of sortedRouteSummaryByCode) {
      const routeCode = String(routeItem.routeCode || '').trim();
      if (routeCode && mixedRouteCodesSet.has(routeCode)) {
        const [maleRow, femaleRow] = toMixedRouteGenderRows(routeItem);
        tableRows.push(maleRow, femaleRow);
        continue;
      }

      tableRows.push(toRouteRow(routeItem));
    }

    const sections = [
      {
        title: 'جدول الخطوط',
        meta: `عدد الصفوف: ${tableRows.length}`,
        headers,
        rows: tableRows
      }
    ];

    const weekLabel = String(weeklyForm.weekLabel || '').trim();
    const weekRange = weeklyForm.startDate && weeklyForm.endDate
      ? `${weeklyForm.startDate} إلى ${weeklyForm.endDate}`
      : 'غير محدد';

    try {
      setAttendanceExportLoading(true);
      await exportReportAsPdf(
        {
          title: 'تقرير إحصائيات الحضور الشامل',
          subtitleLines: [
            `الأسبوع: ${weekLabel || 'الأسبوع الحالي'}`,
            `الفترة: ${weekRange}`,
            `الأيام المصدرة: ${orderedStudyDays.join(' | ')}`,
            'ملاحظة: يشمل الجدول كل الخطوط (العادية والمشتركة) معًا.'
          ],
          sections
        },
        'attendance_comprehensive_report.pdf'
      );
    } catch (_error) {
      setAttendanceExportError('تعذر إنشاء ملف التصدير الشامل. حاول مرة أخرى.');
    } finally {
      setAttendanceExportLoading(false);
    }
  }

  const bookingEarlySchedules = useMemo(
    () => bookingInsights.schedules.filter((item) => item.bookingType === 'early'),
    [bookingInsights.schedules]
  );

  const bookingLateSchedules = useMemo(
    () => bookingInsights.schedules.filter((item) => item.bookingType === 'late'),
    [bookingInsights.schedules]
  );

  const totalStudentsCount = subscriptionStudents.length;

  const attendanceCoverageRate = useMemo(() => {
    if (!totalStudentsCount) {
      return 0;
    }

    return Number(((totalRegisteredStudents / totalStudentsCount) * 100).toFixed(1));
  }, [totalRegisteredStudents, totalStudentsCount]);

  const bookingCapacitySummary = useMemo(() => {
    const schedules = Array.isArray(bookingInsights.schedules) ? bookingInsights.schedules : [];
    const totalCapacity = schedules.reduce((sum, item) => sum + Number(item.capacity || 0), 0);
    const totalBooked = schedules.reduce((sum, item) => sum + Number(item.bookedCount || 0), 0);
    const totalAvailable = Math.max(0, totalCapacity - totalBooked);
    const occupancyRate = totalCapacity > 0
      ? Number(((totalBooked / totalCapacity) * 100).toFixed(1))
      : 0;

    return {
      totalCapacity,
      totalBooked,
      totalAvailable,
      occupancyRate
    };
  }, [bookingInsights.schedules]);

  const dayDistributionRows = useMemo(() => {
    const dayMap = new Map(WEEK_DAYS.map((dayName) => [dayName, 0]));

    for (const routeItem of routeSummary) {
      const dayBuckets = buildRouteDaysSummary(routeItem.records, routeItem.routeCode);
      for (const dayBucket of dayBuckets) {
        const current = Number(dayMap.get(dayBucket.dayName) || 0);
        dayMap.set(dayBucket.dayName, current + Number(dayBucket.studentCount || 0));
      }
    }

    return WEEK_DAYS
      .map((dayName) => ({
        dayName,
        count: Number(dayMap.get(dayName) || 0)
      }))
      .filter((item) => item.count > 0)
      .sort((left, right) => right.count - left.count);
  }, [routeSummary]);

  const topRoutesRows = useMemo(
    () => sortedRouteSummaryByCode
      .map((routeItem, index) => {
        const isMixed = mixedRouteCodesSet.has(String(routeItem.routeCode || '').trim());
        const genderCounts = isMixed ? getRouteGenderCounts(routeItem) : { maleCount: 0, femaleCount: 0 };

        return {
        rank: index + 1,
        routeName: String(routeItem.routeName || '-').trim() || '-',
        routeCode: String(routeItem.routeCode || '-').trim() || '-',
        students: Number(routeItem.studentCount || 0),
        isMixed,
        maleCount: genderCounts.maleCount,
        femaleCount: genderCounts.femaleCount
      };
      })
      .sort((left, right) => right.students - left.students)
      .slice(0, 10),
    [mixedRouteCodesSet, sortedRouteSummaryByCode]
  );

  const topBusesRows = useMemo(
    () => (Array.isArray(bookingInsights.schedules) ? bookingInsights.schedules : [])
      .map((schedule, index) => {
        const capacity = Number(schedule.capacity || 0);
        const booked = Number(schedule.bookedCount || 0);
        const occupancy = capacity > 0 ? Number(((booked / capacity) * 100).toFixed(1)) : 0;

        return {
          rank: index + 1,
          busName: String(schedule.busName || 'بدون اسم').trim(),
          bookingType: schedule.bookingType === 'early' ? 'بدري' : 'متأخر',
          routeName: String(schedule.routeName || '-').trim() || '-',
          departureTime: String(schedule.departureTime || '-').trim() || '-',
          booked,
          capacity,
          occupancy
        };
      })
      .sort((left, right) => {
        if (right.booked !== left.booked) {
          return right.booked - left.booked;
        }

        return right.occupancy - left.occupancy;
      })
      .slice(0, 5)
      .map((item, index) => ({ ...item, rank: index + 1 })),
    [bookingInsights.schedules]
  );

  const attendanceCoverageByRouteRows = useMemo(() => {
    const map = new Map();

    const ensureBucket = (routeNameValue, routeCodeValue) => {
      const routeName = String(routeNameValue || 'بدون خط').trim() || 'بدون خط';
      const routeCode = String(routeCodeValue || '').trim();
      const key = routeCode ? `${routeName}__${routeCode}` : routeName;

      if (!map.has(key)) {
        map.set(key, {
          routeName,
          routeCode,
          totalStudents: 0,
          attendedStudents: 0
        });
      }

      return map.get(key);
    };

    for (const student of subscriptionStudents) {
      const routeName = String(student?.route || 'بدون خط').trim() || 'بدون خط';
      const routeCode = String(student?.routeCode || '').trim();
      const bucket = ensureBucket(routeName, routeCode);
      bucket.totalStudents += 1;
    }

    for (const routeItem of routeSummary) {
      const routeName = String(routeItem?.routeName || 'بدون خط').trim() || 'بدون خط';
      const routeCode = String(routeItem?.routeCode || '').trim();
      const bucket = ensureBucket(routeName, routeCode);
      bucket.attendedStudents += Number(routeItem?.studentCount || 0);
    }

    const parseRouteCode = (value) => {
      const routeCode = String(value || '').trim();
      const matched = routeCode.match(/^([A-Za-z\u0600-\u06FF]+)?\s*(\d+)$/);
      if (!matched) {
        return {
          prefix: routeCode,
          number: Number.POSITIVE_INFINITY
        };
      }

      return {
        prefix: String(matched[1] || '').trim(),
        number: Number(matched[2] || Number.POSITIVE_INFINITY)
      };
    };

    return Array.from(map.values())
      .map((item) => ({
        ...item,
        coverageRate: item.totalStudents > 0
          ? Number(((item.attendedStudents / item.totalStudents) * 100).toFixed(1))
          : 0,
        gap: Math.max(0, Number(item.totalStudents || 0) - Number(item.attendedStudents || 0))
      }))
      .sort((left, right) => {
        const leftCode = parseRouteCode(left.routeCode);
        const rightCode = parseRouteCode(right.routeCode);

        const byPrefix = leftCode.prefix.localeCompare(rightCode.prefix, 'ar', { sensitivity: 'base' });
        if (byPrefix !== 0) {
          return byPrefix;
        }

        if (leftCode.number !== rightCode.number) {
          return leftCode.number - rightCode.number;
        }

        const byCode = String(left.routeCode || '').localeCompare(String(right.routeCode || ''), 'ar', { numeric: true, sensitivity: 'base' });
        if (byCode !== 0) {
          return byCode;
        }

        return String(left.routeName || '').localeCompare(String(right.routeName || ''), 'ar', { sensitivity: 'base' });
      });
  }, [routeSummary, subscriptionStudents]);

  const bookingCoverageByBusRows = useMemo(() => {
    const schedules = Array.isArray(bookingInsights.schedules) ? bookingInsights.schedules : [];

    const normalizeRows = (type) => schedules
      .filter((item) => item.bookingType === type)
      .map((item) => {
        const booked = Number(item.bookedCount || 0);
        const capacity = Number(item.capacity || 0);
        const occupancy = capacity > 0 ? Number(((booked / capacity) * 100).toFixed(1)) : 0;
        return {
          id: String(item.id || `${type}-${item.busName || ''}-${item.departureTime || ''}`),
          busName: String(item.busName || 'بدون اسم').trim() || 'بدون اسم',
          routeName: String(item.routeName || 'بدون خط').trim() || 'بدون خط',
          departureTime: String(item.departureTime || '-').trim() || '-',
          booked,
          capacity,
          occupancy,
          unbooked: Math.max(0, capacity - booked)
        };
      })
      .sort((left, right) => {
        if (right.booked !== left.booked) {
          return right.booked - left.booked;
        }

        return right.occupancy - left.occupancy;
      });

    return {
      early: normalizeRows('early'),
      late: normalizeRows('late')
    };
  }, [bookingInsights.schedules]);

  const dataQualityMetrics = useMemo(() => {
    let missingPhone = 0;
    let missingRouteCode = 0;
    let missingProgram = 0;

    for (const student of subscriptionStudents) {
      if (!String(student?.phoneNumber || '').trim()) {
        missingPhone += 1;
      }

      if (!String(student?.routeCode || '').trim()) {
        missingRouteCode += 1;
      }

      if (!String(student?.program || '').trim()) {
        missingProgram += 1;
      }
    }

    return {
      missingPhone,
      missingRouteCode,
      missingProgram
    };
  }, [subscriptionStudents]);

  const advancedAttendanceMetrics = useMemo(() => {
    const uniqueStudentAttendance = new Map();

    for (const routeItem of routeSummary) {
      const records = Array.isArray(routeItem.records) ? routeItem.records : [];
      for (const record of records) {
        const studentId = String(record?.studentId || '').trim();
        if (!studentId || uniqueStudentAttendance.has(studentId)) {
          continue;
        }

        const genderValue = String(record?.selectedGender || '').trim().toLowerCase();
        uniqueStudentAttendance.set(studentId, genderValue);
      }
    }

    const uniqueCount = uniqueStudentAttendance.size;
    let maleCount = 0;
    let femaleCount = 0;
    for (const gender of uniqueStudentAttendance.values()) {
      if (gender === 'male') {
        maleCount += 1;
      } else if (gender === 'female') {
        femaleCount += 1;
      }
    }

    const unknownGenderCount = Math.max(0, uniqueCount - maleCount - femaleCount);
    const maleRate = uniqueCount > 0 ? Number(((maleCount / uniqueCount) * 100).toFixed(1)) : 0;
    const femaleRate = uniqueCount > 0 ? Number(((femaleCount / uniqueCount) * 100).toFixed(1)) : 0;

    return {
      uniqueCount,
      maleCount,
      femaleCount,
      unknownGenderCount,
      maleRate,
      femaleRate
    };
  }, [routeSummary]);

  const routeConcentrationMetrics = useMemo(() => {
    const sorted = [...topRoutesRows].sort((left, right) => right.students - left.students);
    const total = sorted.reduce((sum, item) => sum + Number(item.students || 0), 0);
    const top3 = sorted.slice(0, 3).reduce((sum, item) => sum + Number(item.students || 0), 0);
    const top5 = sorted.slice(0, 5).reduce((sum, item) => sum + Number(item.students || 0), 0);

    return {
      totalAttendanceRows: total,
      top3Share: total > 0 ? Number(((top3 / total) * 100).toFixed(1)) : 0,
      top5Share: total > 0 ? Number(((top5 / total) * 100).toFixed(1)) : 0
    };
  }, [topRoutesRows]);

  const bookingTypePerformance = useMemo(() => {
    const schedules = Array.isArray(bookingInsights.schedules) ? bookingInsights.schedules : [];
    const summarize = (type) => {
      const rows = schedules.filter((item) => item.bookingType === type);
      const capacity = rows.reduce((sum, item) => sum + Number(item.capacity || 0), 0);
      const booked = rows.reduce((sum, item) => sum + Number(item.bookedCount || 0), 0);
      const occupancy = capacity > 0 ? Number(((booked / capacity) * 100).toFixed(1)) : 0;

      return {
        schedulesCount: rows.length,
        capacity,
        booked,
        occupancy
      };
    };

    return {
      early: summarize('early'),
      late: summarize('late')
    };
  }, [bookingInsights.schedules]);

  const dataCompletenessRate = useMemo(() => {
    if (!totalStudentsCount) {
      return 0;
    }

    const totalMissingFields = dataQualityMetrics.missingPhone + dataQualityMetrics.missingRouteCode + dataQualityMetrics.missingProgram;
    const maxFields = totalStudentsCount * 3;
    const completeness = maxFields > 0 ? ((maxFields - totalMissingFields) / maxFields) * 100 : 0;
    return Number(Math.max(0, completeness).toFixed(1));
  }, [dataQualityMetrics.missingPhone, dataQualityMetrics.missingProgram, dataQualityMetrics.missingRouteCode, totalStudentsCount]);

  const weeklyWindowLabel = useMemo(() => {
    if (weeklyForm.startDate && weeklyForm.endDate) {
      return `${weeklyForm.startDate} إلى ${weeklyForm.endDate}`;
    }

    return 'غير محدد';
  }, [weeklyForm.startDate, weeklyForm.endDate]);

  function buildGeneralAnalyticsSections(scope = 'all') {
    const sections = [
      {
        key: 'overview',
        title: 'ملخص تنفيذي',
        headers: ['م', 'المؤشر', 'القيمة'],
        rows: [
          [1, 'إجمالي الطلاب في البيانات', totalStudentsCount],
          [2, 'عدد المسجلين حضور', totalRegisteredStudents],
          [3, 'نسبة تغطية الحضور', `${attendanceCoverageRate}%`],
          [4, 'غير المسجلين (مستهدف)', missingTargetNotSubmitted.length],
          [5, 'المسجلون (أسبوعي/داخلي)', weeklyTargetSubmitted.length],
          [6, 'إجمالي خطوط الحضور النشطة', routeSummary.length],
          [7, 'الأسبوع الحالي', weeklyForm.weekLabel || 'الأسبوع الحالي'],
          [8, 'فترة الأسبوع', weeklyWindowLabel],
          [9, 'حالة الأسبوع', weeklyForm.isOpen ? 'مفتوح' : 'مغلق'],
          [10, 'اكتمال البيانات', `${dataCompletenessRate}%`],
          [11, 'نسبة تركّز الحضور في أعلى 3 خطوط', `${routeConcentrationMetrics.top3Share}%`],
          [12, 'نسبة تركّز الحضور في أعلى 5 خطوط', `${routeConcentrationMetrics.top5Share}%`]
        ]
      },
      {
        key: 'attendance',
        title: 'تحليل الحضور حسب الخط',
        headers: ['الترتيب', 'اسم الخط', 'الكود', 'عدد المسجلين'],
        rows: topRoutesRows.map((item) => [item.rank, item.routeName, item.routeCode, item.students])
      },
      {
        key: 'attendance',
        title: 'توزيع الحضور حسب اليوم',
        headers: ['م', 'اليوم', 'إجمالي الحضور'],
        rows: dayDistributionRows.map((item, index) => [index + 1, item.dayName, item.count])
      },
      {
        key: 'bookings',
        title: 'كفاءة الحجوزات',
        headers: ['م', 'المؤشر', 'القيمة'],
        rows: [
          [1, 'عدد الباصات الظاهرة في تاريخ الحجز', bookingInsights.totalSchedules || 0],
          [2, 'إجمالي المقاعد', bookingCapacitySummary.totalCapacity],
          [3, 'إجمالي المحجوز', bookingCapacitySummary.totalBooked],
          [4, 'إجمالي المتاح', bookingCapacitySummary.totalAvailable],
          [5, 'معدل إشغال المقاعد', `${bookingCapacitySummary.occupancyRate}%`],
          [6, 'حجوزات بدري (عدد باصات)', bookingEarlySchedules.length],
          [7, 'حجوزات متأخر (عدد باصات)', bookingLateSchedules.length],
          [8, 'تاريخ الحجز المحلل', bookingDate || '-'],
          [9, 'إشغال الباص البدري', `${bookingTypePerformance.early.occupancy}%`],
          [10, 'إشغال الباص المتأخر', `${bookingTypePerformance.late.occupancy}%`],
          [11, 'مقاعد بدري محجوزة/متاحة', `${bookingTypePerformance.early.booked} / ${bookingTypePerformance.early.capacity}`],
          [12, 'مقاعد متأخر محجوزة/متاحة', `${bookingTypePerformance.late.booked} / ${bookingTypePerformance.late.capacity}`]
        ]
      },
      {
        key: 'attendance',
        title: 'التركيبة الديموغرافية للحضور',
        headers: ['م', 'المؤشر', 'القيمة'],
        rows: [
          [1, 'إجمالي طلاب الحضور (فريد)', advancedAttendanceMetrics.uniqueCount],
          [2, 'ذكور', `${advancedAttendanceMetrics.maleCount} (${advancedAttendanceMetrics.maleRate}%)`],
          [3, 'إناث', `${advancedAttendanceMetrics.femaleCount} (${advancedAttendanceMetrics.femaleRate}%)`],
          [4, 'غير محدد النوع', advancedAttendanceMetrics.unknownGenderCount]
        ]
      },
      {
        key: 'bookings',
        title: 'أفضل الباصات حسب الإشغال',
        headers: ['الترتيب', 'الباص', 'النوع', 'الخط', 'التحرك', 'المحجوز', 'السعة', 'الإشغال %'],
        rows: topBusesRows.map((item) => [
          item.rank,
          item.busName,
          item.bookingType,
          item.routeName,
          item.departureTime,
          item.booked,
          item.capacity,
          `${item.occupancy}%`
        ])
      },
      {
        key: 'quality',
        title: 'مؤشرات جودة البيانات',
        headers: ['م', 'المؤشر', 'القيمة'],
        rows: [
          [1, 'طلاب بدون رقم هاتف', dataQualityMetrics.missingPhone],
          [2, 'طلاب بدون كود خط', dataQualityMetrics.missingRouteCode],
          [3, 'طلاب بدون برنامج', dataQualityMetrics.missingProgram],
          [4, 'الخطوط المختلطة المفعلة', mixedRouteCodesSet.size],
          [5, 'عدد أيام الأسبوع المفتوحة', Array.isArray(weeklyForm.openDays) ? weeklyForm.openDays.length : 0],
          [6, 'الحجز البدري مفتوح', bookingControlForm.earlyEnabled ? 'نعم' : 'لا'],
          [7, 'الحجز المتأخر مفتوح', bookingControlForm.lateEnabled ? 'نعم' : 'لا'],
          [8, 'تنظيف تلقائي للحجوزات القديمة', bookingControlForm.autoCleanupOldBookings ? 'مفعل' : 'متوقف'],
          [9, 'نسبة اكتمال البيانات الكلية', `${dataCompletenessRate}%`]
        ]
      }
    ];

    const scopeMap = {
      attendance: ['overview', 'attendance'],
      bookings: ['overview', 'bookings'],
      students: ['overview', 'quality'],
      all: ['overview', 'attendance', 'bookings', 'quality']
    };

    const allowed = scopeMap[scope] || scopeMap.all;
    return sections
      .filter((section) => allowed.includes(section.key))
      .map(({ key, ...section }) => section);
  }

  async function handleExportGeneralAnalyticsPdf(scope = 'all') {
    setGeneralAnalyticsExportError('');

    const sections = buildGeneralAnalyticsSections(scope);
    if (sections.length === 0) {
      setGeneralAnalyticsExportError('لا توجد بيانات متاحة للتصدير الآن.');
      return;
    }

    const weekLabel = String(weeklyForm.weekLabel || '').trim() || 'الأسبوع الحالي';
    const fileScope = String(scope || 'all').replace(/[^a-z-]/gi, '_');

    try {
      setGeneralAnalyticsExportLoading(true);
      await exportReportAsPdf(
        {
          title: 'تقرير إحصائيات عامة وتحليلات',
          subtitleLines: [
            `النطاق: ${scope === 'all' ? 'شامل' : scope === 'attendance' ? 'الحضور' : scope === 'bookings' ? 'الحجوزات' : 'الطلاب وجودة البيانات'}`,
            `الأسبوع: ${weekLabel}`,
            `فترة الأسبوع: ${weeklyWindowLabel}`,
            `تاريخ الحجز: ${bookingDate || '-'}`,
            `آخر تحديث بيانات مركزية: ${snapshotGeneratedAt ? new Date(snapshotGeneratedAt).toLocaleString('ar-EG') : 'غير متاح'}`
          ],
          sections
        },
        `general_analytics_${fileScope}_${bookingDate || 'date'}.pdf`
      );
    } catch (_error) {
      setGeneralAnalyticsExportError('تعذر تصدير تقرير التحليلات. حاول مرة أخرى.');
    } finally {
      setGeneralAnalyticsExportLoading(false);
    }
  }

  function openBookingStudentsModal(schedule) {
    setBookingPdfError('');
    setSelectedBookingSchedule(schedule);
    setBookingStudentsModalOpen(true);
  }

  function closeBookingStudentsModal() {
    setBookingPdfError('');
    setSelectedBookingSchedule(null);
    setBookingStudentsModalOpen(false);
  }

  async function handleExportBookingStudentsPdf() {
    setBookingPdfError('');

    if (!selectedBookingSchedule) {
      setBookingPdfError('لا يوجد باص محدد للتصدير.');
      return;
    }

    if (selectedBookingStudentsSorted.length === 0) {
      setBookingPdfError('لا يوجد طلبة مسجلون على هذا الباص حاليًا.');
      return;
    }

    const bookingTypeLabel = selectedBookingSchedule.bookingType === 'early' ? 'بدري' : 'متأخر';
    const busName = String(selectedBookingSchedule.busName || 'بدون اسم').trim();
    const routeName = String(selectedBookingSchedule.routeName || '').trim() || '-';
    const departureTime = String(selectedBookingSchedule.departureTime || '').trim() || '-';
    const studentsCount = selectedBookingStudentsSorted.length;

    const rows = selectedBookingStudentsSorted.map((booking, index) => {
      const studentBaseRouteName = String(booking.route || '').trim();
      const studentBaseRouteCode = String(booking.routeCode || '').trim();
      const studentBaseRoute = studentBaseRouteName && studentBaseRouteCode
        ? `${studentBaseRouteName} (${studentBaseRouteCode})`
        : studentBaseRouteName || studentBaseRouteCode || '-';

      return [
        index + 1,
        booking.fullName || '-',
        booking.studentId || '-',
        studentBaseRoute
      ];
    });

    const sanitizedBusName = busName.replace(/\s+/g, '_');

    try {
      setBookingPdfLoading(true);
      await exportReportAsPdf(
        {
          title: 'تقرير تفاصيل حجز باص',
          subtitleLines: [
            `اسم الباص: ${busName}`,
            `نوع الحجز: ${bookingTypeLabel}`,
            `وصف الخط: ${routeName}`,
            `وقت التحرك: ${departureTime}`,
            `عدد المسجلين: ${studentsCount}`,
            `تاريخ التقرير: ${bookingDate}`
          ],
          sections: [
            {
              title: 'بيانات الطلبة المسجلين',
              meta: `إجمالي الطلبة: ${studentsCount}`,
              headers: ['م', 'الاسم', 'الرقم الجامعي', 'الخط الأساسي'],
              rows
            }
          ]
        },
        `bus_booking_${sanitizedBusName || 'report'}_${bookingDate}.pdf`
      );
    } catch (_error) {
      setBookingPdfError('تعذر تصدير بيانات الباص. حاول مرة أخرى.');
    } finally {
      setBookingPdfLoading(false);
    }
  }

  function toggleDaysSelection(setter, dayName) {
    setter((previous) => {
      if (previous.activeDays.includes(dayName)) {
        return {
          ...previous,
          activeDays: previous.activeDays.filter((item) => item !== dayName)
        };
      }

      return {
        ...previous,
        activeDays: [...previous.activeDays, dayName]
      };
    });
  }

  async function handleCreateSchedule(bookingType) {
    setScheduleSubmitError('');
    setScheduleSubmitMessage('');

    const formState = bookingType === 'early' ? earlyForm : lateForm;
    const {
      busName,
      routeName,
      departureTime,
      bookingStartTime,
      bookingEndTime,
      bookingStartOffsetDays,
      bookingEndOffsetDays,
      activeDays,
      validFrom,
      validTo,
      capacity
    } = formState;

    if (!busName.trim() || !routeName.trim() || !departureTime || !bookingStartTime || !bookingEndTime || !capacity) {
      setScheduleSubmitError('يرجى إدخال كل بيانات الباص قبل الحفظ.');
      return;
    }

    if (!Array.isArray(activeDays) || activeDays.length === 0) {
      setScheduleSubmitError('اختر يومًا واحدًا على الأقل لتكرار الباص.');
      return;
    }

    if (validFrom && validTo && String(validTo) < String(validFrom)) {
      setScheduleSubmitError('تاريخ انتهاء التفعيل يجب أن يكون بعد تاريخ البداية.');
      return;
    }

    try {
      setScheduleSubmitLoading(true);
      await createBusSchedule({
        bookingType,
        busName: busName.trim(),
        routeName: routeName.trim(),
        departureTime,
        isRecurring: true,
        activeDays,
        validFrom: validFrom || null,
        validTo: validTo || null,
        bookingStartTime,
        bookingEndTime,
        bookingStartOffsetDays: Number(bookingStartOffsetDays),
        bookingEndOffsetDays: Number(bookingEndOffsetDays),
        bookingStartAt: null,
        bookingEndAt: null,
        capacity: Number(capacity)
      });

      setScheduleSubmitMessage('✅ تم إضافة الباص بنجاح.');
      if (bookingType === 'early') {
        setEarlyForm(getDefaultScheduleForm('early'));
      } else {
        setLateForm(getDefaultScheduleForm('late'));
      }

      await refreshSchedules();
    } catch (error) {
      setScheduleSubmitError('تعذر إضافة الباص. حاول مرة أخرى.');
    } finally {
      setScheduleSubmitLoading(false);
    }
  }

  function openEditSchedule(schedule) {
    setEditingSchedule(schedule);
    setEditForm({
      busName: schedule.busName || '',
      routeName: schedule.routeName || '',
      departureTime: schedule.departureTime || '',
      bookingStartTime: schedule.bookingStartTime || '',
      bookingEndTime: schedule.bookingEndTime || '',
      bookingStartOffsetDays: Number(schedule.bookingStartOffsetDays || 0),
      bookingEndOffsetDays: Number(schedule.bookingEndOffsetDays || 0),
      activeDays: Array.isArray(schedule.activeDays) ? schedule.activeDays : [],
      validFrom: schedule.validFrom || '',
      validTo: schedule.validTo || '',
      capacity: String(schedule.capacity || '')
    });
    setEditError('');
    setEditModalOpen(true);
  }

  async function handleSaveEdit() {
    if (!editingSchedule) {
      return;
    }

    setEditError('');

    if (!editForm.busName.trim() || !editForm.routeName.trim() || !editForm.departureTime || !editForm.bookingStartTime || !editForm.bookingEndTime || !editForm.capacity) {
      setEditError('يرجى إدخال كل بيانات الباص قبل الحفظ.');
      return;
    }

    if (!Array.isArray(editForm.activeDays) || editForm.activeDays.length === 0) {
      setEditError('اختر يومًا واحدًا على الأقل.');
      return;
    }

    if (editForm.validFrom && editForm.validTo && String(editForm.validTo) < String(editForm.validFrom)) {
      setEditError('تاريخ انتهاء التفعيل يجب أن يكون بعد تاريخ البداية.');
      return;
    }

    try {
      setEditLoading(true);
      await updateBusSchedule(editingSchedule.id, {
        busName: editForm.busName.trim(),
        routeName: editForm.routeName.trim(),
        departureTime: editForm.departureTime,
        bookingStartTime: editForm.bookingStartTime,
        bookingEndTime: editForm.bookingEndTime,
        bookingStartOffsetDays: Number(editForm.bookingStartOffsetDays),
        bookingEndOffsetDays: Number(editForm.bookingEndOffsetDays),
        activeDays: editForm.activeDays,
        validFrom: editForm.validFrom || null,
        validTo: editForm.validTo || null,
        capacity: Number(editForm.capacity)
      });

      setEditModalOpen(false);
      setEditingSchedule(null);
      await refreshSchedules();
    } catch (error) {
      setEditError('تعذر حفظ التعديلات.');
    } finally {
      setEditLoading(false);
    }
  }

  async function handleDeleteSchedule(scheduleId) {
    const ok = window.confirm('هل أنت متأكد من حذف هذا الباص؟ سيتم حذف كل الحجوزات المرتبطة به نهائيًا أيضًا.');
    if (!ok) {
      return;
    }

    try {
      setScheduleLoading(true);
      const result = await deleteBusSchedule(scheduleId);
      await refreshSchedules();
      const refreshedInsights = await fetchBusBookingInsights(bookingDate);
      setBookingInsights(refreshedInsights);
      setSelectedBookingSchedule(null);
      setBookingStudentsModalOpen(false);
      setScheduleSubmitMessage(`✅ تم حذف الباص وحذف ${result.deletedBookingsCount || 0} سجل حجز مرتبط به.`);
    } catch (error) {
      setScheduleError('تعذر حذف الباص.');
    } finally {
      setScheduleLoading(false);
    }
  }

  async function handleToggleSchedule(schedule) {
    try {
      setScheduleLoading(true);
      await toggleBusScheduleActive(schedule.id, !schedule.isActive);
      await refreshSchedules();
    } catch (error) {
      setScheduleError('تعذر تغيير حالة الباص.');
    } finally {
      setScheduleLoading(false);
    }
  }

  async function handleSaveWeek() {
    setWeeklyError('');
    setWeeklyMessage('');

    if (!weeklyForm.startDate || !weeklyForm.endDate || !weeklyForm.closesAt) {
      setWeeklyError('يرجى تحديد بداية الأسبوع ونهايته وموعد غلق التسجيل.');
      return;
    }

    if (weeklyForm.openDays.length === 0) {
      setWeeklyError('اختر يومًا واحدًا على الأقل من أيام الأسبوع.');
      return;
    }

    try {
      setWeeklyLoading(true);
      await saveWeeklyWindowConfig({
        weekLabel: weeklyForm.weekLabel || 'الأسبوع الحالي',
        startDate: weeklyForm.startDate,
        endDate: weeklyForm.endDate,
        openDays: weeklyForm.openDays,
        mixedRouteCodes: weeklyForm.mixedRouteCodes,
        closesAt: new Date(weeklyForm.closesAt).toISOString(),
        isOpen: weeklyForm.isOpen
      });
      setWeeklyMessage('✅ تم حفظ إعدادات الأسبوع بنجاح.');
    } catch (error) {
      setWeeklyError('تعذر حفظ إعدادات الأسبوع.');
    } finally {
      setWeeklyLoading(false);
    }
  }

  async function handleDeleteWeek() {
    setWeeklyError('');
    setWeeklyMessage('');

    try {
      setWeeklyLoading(true);
      await deleteWeeklyWindowConfig();
      setWeeklyMessage('✅ تم حذف الأسبوع الحالي بنجاح.');
      setWeeklyForm({
        weekLabel: '',
        startDate: '',
        endDate: '',
        closesAt: '',
        openDays: [...WEEK_DAYS],
        mixedRouteCodes: [],
        isOpen: true
      });
    } catch (error) {
      setWeeklyError('تعذر حذف الأسبوع الحالي.');
    } finally {
      setWeeklyLoading(false);
    }
  }

  async function handleDeleteCurrentWeekAttendance() {
    setSettingsError('');
    setSettingsMessage('');

    if (!currentWeekKey) {
      setSettingsError('لا يمكن تحديد الأسبوع الحالي. احفظ إعدادات الأسبوع أولاً أو أدخل أسبوعًا يدويًا.');
      return;
    }

    const ok = window.confirm(`سيتم حذف كل سجلات الحضور للأسبوع: ${currentWeekKey}. هل أنت متأكد؟`);
    if (!ok) {
      return;
    }

    try {
      setSettingsLoading(true);
      const result = await deleteAttendanceByWeekKey(currentWeekKey);
      await refreshAttendanceInsightsView();
      setSettingsMessage(`✅ تم حذف ${result.deletedCount} سجل من الأسبوع الحالي.`);
    } catch (_error) {
      setSettingsError('تعذر حذف سجلات الأسبوع الحالي.');
    } finally {
      setSettingsLoading(false);
    }
  }

  async function handleDeleteManualWeekAttendance() {
    setSettingsError('');
    setSettingsMessage('');

    const normalizedWeekKey = String(manualWeekKey || '').trim();
    if (!normalizedWeekKey) {
      setSettingsError('أدخل قيمة الأسبوع أولاً بصيغة: YYYY-MM-DD_YYYY-MM-DD');
      return;
    }

    const ok = window.confirm(`سيتم حذف سجلات الأسبوع: ${normalizedWeekKey}. هل أنت متأكد؟`);
    if (!ok) {
      return;
    }

    try {
      setSettingsLoading(true);
      const result = await deleteAttendanceByWeekKey(normalizedWeekKey);
      await refreshAttendanceInsightsView();
      setSettingsMessage(`✅ تم حذف ${result.deletedCount} سجل للأسبوع ${normalizedWeekKey}.`);
    } catch (_error) {
      setSettingsError('تعذر حذف السجلات لهذا الأسبوع.');
    } finally {
      setSettingsLoading(false);
    }
  }

  async function handleCleanupOldAttendance() {
    setSettingsError('');
    setSettingsMessage('');

    const keepValue = Math.max(0, Number(keepLatestWeeks) || 0);
    const ok = keepValue === 0
      ? window.confirm('سيتم حذف كل سجلات الحضور بدون أي احتفاظ. هل تريد المتابعة؟')
      : window.confirm(`سيتم الاحتفاظ بآخر ${keepValue} أسبوع وحذف الأقدم. هل تريد المتابعة؟`);
    if (!ok) {
      return;
    }

    try {
      setSettingsLoading(true);
      const result = await cleanupOldAttendanceRecords({ keepLatestWeeks: keepValue });
      await refreshAttendanceInsightsView();
      if (result.deletedCount === 0) {
        setSettingsMessage('✅ لا توجد أسابيع قديمة للحذف حالياً.');
      } else {
        setSettingsMessage(`✅ تم تنظيف ${result.deletedCount} سجل من ${result.deletedWeeks.length} أسبوع قديم.`);
      }
    } catch (_error) {
      setSettingsError('تعذر تنفيذ التنظيف التلقائي للسجلات.');
    } finally {
      setSettingsLoading(false);
    }
  }

  async function handleDeleteAllAttendance() {
    setSettingsError('');
    setSettingsMessage('');

    const ok = window.confirm('سيتم حذف جميع سجلات الحضور بالكامل. هذا الإجراء لا يمكن التراجع عنه. متابعة؟');
    if (!ok) {
      return;
    }

    try {
      setSettingsLoading(true);
      const result = await deleteAllAttendanceRecords();
      await refreshAttendanceInsightsView();
      setSettingsMessage(`✅ تم حذف كل سجلات الحضور (${result.deletedCount} سجل).`);
    } catch (_error) {
      setSettingsError('تعذر حذف جميع سجلات الحضور.');
    } finally {
      setSettingsLoading(false);
    }
  }

  async function handleSaveMixedRoutesSettings() {
    setSettingsError('');
    setSettingsMessage('');

    if (!weeklyForm.startDate || !weeklyForm.endDate || !weeklyForm.closesAt) {
      setSettingsError('لحفظ الخطوط المختلطة، يلزم وجود أسبوع محفوظ (بداية/نهاية/غلق).');
      return;
    }

    try {
      setSettingsLoading(true);
      await saveWeeklyWindowConfig({
        weekLabel: weeklyForm.weekLabel || 'الأسبوع الحالي',
        startDate: weeklyForm.startDate,
        endDate: weeklyForm.endDate,
        openDays: weeklyForm.openDays,
        mixedRouteCodes: weeklyForm.mixedRouteCodes,
        closesAt: new Date(weeklyForm.closesAt).toISOString(),
        isOpen: weeklyForm.isOpen
      });
      setSettingsMessage('✅ تم حفظ إعدادات الخطوط المختلطة بنجاح.');
    } catch (_error) {
      setSettingsError('تعذر حفظ إعدادات الخطوط المختلطة.');
    } finally {
      setSettingsLoading(false);
    }
  }

  async function handleSaveBookingControlSettings() {
    setSettingsError('');
    setSettingsMessage('');

    if (!bookingControlForm.earlyEnabled && !bookingControlForm.lateEnabled) {
      setSettingsError('لا يمكن إغلاق الباص البدري والمتأخر معًا. فعّل نوعًا واحدًا على الأقل.');
      return;
    }

    try {
      setSettingsLoading(true);
      await saveBookingControlConfig({
        mode: 'auto',
        manualServiceDate: '',
        earlyEnabled: bookingControlForm.earlyEnabled,
        lateEnabled: bookingControlForm.lateEnabled,
        autoCleanupOldBookings: bookingControlForm.autoCleanupOldBookings
      });
      setSettingsMessage('✅ تم حفظ إعدادات التحكم في الحجز بنجاح.');
    } catch (_error) {
      setSettingsError('تعذر حفظ إعدادات التحكم في الحجز.');
    } finally {
      setSettingsLoading(false);
    }
  }

  async function handleResetBusBookingsOnly(bookingType) {
    setSettingsError('');
    setSettingsMessage('');

    const normalizedBookingType = String(bookingType || '').trim();
    const bookingTypeLabel = normalizedBookingType === 'early' ? 'الباص البدري' : 'الباص المتأخر';

    const ok = window.confirm(
      `سيتم حذف كل سجلات حجوزات ${bookingTypeLabel} نهائيًا وتصفير عدادات ${bookingTypeLabel} فقط، بدون أي تغيير في مواعيد الباصات أو إعدادات الحجز أو الحضور الأسبوعي. متابعة؟`
    );
    if (!ok) {
      return;
    }

    try {
      setSettingsLoading(true);
      const result = await resetBusBookingsAndCounters(normalizedBookingType);
      await refreshSchedules();
      const refreshedInsights = await fetchBusBookingInsights(bookingDate);
      setBookingInsights(refreshedInsights);
      setSelectedBookingSchedule(null);
      setBookingStudentsModalOpen(false);

      setSettingsMessage(
        `✅ تم تصفير ${bookingTypeLabel} بنجاح: حذف ${result.deletedBookingsCount} سجل حجز وتصفير ${result.resetSchedulesCount} باص.`
      );
    } catch (_error) {
      setSettingsError(`تعذر تصفير حجوزات ${bookingTypeLabel} الآن. حاول مرة أخرى.`);
    } finally {
      setSettingsLoading(false);
    }
  }

  function toggleWeeklyDay(dayName) {
    setWeeklyForm((previous) => {
      if (previous.openDays.includes(dayName)) {
        return {
          ...previous,
          openDays: previous.openDays.filter((item) => item !== dayName)
        };
      }

      return {
        ...previous,
        openDays: [...previous.openDays, dayName]
      };
    });
  }

  function toggleMixedRouteCode(routeCode) {
    setWeeklyForm((previous) => {
      if (previous.mixedRouteCodes.includes(routeCode)) {
        return {
          ...previous,
          mixedRouteCodes: previous.mixedRouteCodes.filter((item) => item !== routeCode)
        };
      }

      return {
        ...previous,
        mixedRouteCodes: [...previous.mixedRouteCodes, routeCode]
      };
    });
  }

  function openRouteModal(routeKey) {
    setSelectedRouteKey(routeKey);
    setSelectedDayName('');
    setPdfError('');
    setAttendanceModalOpen(true);
  }

  function closeRouteModal() {
    setAttendanceModalOpen(false);
    setSelectedDayName('');
    setPdfError('');
  }

  function openSubscriptionDetails(mode) {
    setSubscriptionDetailsMode(mode);
    setSubscriptionDetailsTab(getSubscriptionOrderByMode(mode)[0]);
  }

  function closeSubscriptionDetails() {
    setSubscriptionDetailsMode('');
    setSubscriptionDetailsTab(MISSING_SUBSCRIPTION_ORDER[0]);
  }

  function closeSupervisorGroupDetails() {
    setSelectedSupervisorGroup(null);
  }

  function getRouteDisplayLabelByCode(routeCodeValue) {
    const routeCode = String(routeCodeValue || '').trim();
    if (!routeCode) {
      return '';
    }
    return String(routeDisplayByCode.get(routeCode) || routeCode).trim();
  }

  function getRouteDisplayLabelFromRecord(record, valueKey) {
    const routeCode = String(record?.[valueKey] || '').trim();
    return routeCode ? getRouteDisplayLabelByCode(routeCode) : '';
  }

  async function handleExportSupervisorGroupPdf(group) {
    setSupervisorExportError('');

    const records = Array.isArray(group?.records) ? group.records : [];
    if (records.length === 0) {
      setSupervisorExportError('لا توجد بيانات متاحة لتصدير هذه المجموعة.');
      return;
    }

    const sortedRecords = sortNewestFirst(records);
    const rows = sortedRecords.map((record, index) => {
      const recordedRouteLabel = getRouteDisplayLabelFromRecord(record, 'recordedRouteCode');
      const studentRouteLabel = getRouteDisplayLabelFromRecord(record, 'studentRouteCode');
      const busLabel = String(record?.busName || '').trim();
      const departureTime = String(record?.departureTime || '').trim();
      const busAndTimeLabel = busLabel && departureTime
        ? `${busLabel} (${departureTime})`
        : busLabel || '-';

      return [
        index + 1,
        record.fullName || '-',
        record.studentId || '-',
        getSupervisorAttendanceTypeLabel(record.attendanceType),
        recordedRouteLabel || '-',
        studentRouteLabel || '-',
        busAndTimeLabel,
        record.recordedAt ? new Date(record.recordedAt).toLocaleString('ar-EG') : '-'
      ];
    });

    const serviceDate = String(supervisorAttendanceSummary?.serviceDate || bookingDate || '').trim() || '-';
    const safeTarget = String(group?.targetLabel || 'group').trim().replace(/[^\w\u0600-\u06FF-]+/g, '_');
    const safeSupervisor = String(group?.supervisorName || 'supervisor').trim().replace(/[^\w\u0600-\u06FF-]+/g, '_');

    try {
      setSupervisorExportLoading(true);
      await exportReportAsPdf(
        {
          title: 'تقرير تسجيلات المشرف - مجموعة',
          subtitleLines: [
            `التاريخ: ${serviceDate}`,
            `المشرف: ${group?.supervisorName || '-'}`,
            `النوع: ${getSupervisorAttendanceTypeLabel(group?.attendanceType)}`,
            `المجموعة: ${group?.targetLabel || '-'}`,
            `عدد السجلات: ${rows.length}`
          ],
          sections: [
            {
              title: 'تفاصيل التسجيلات',
              headers: ['م', 'الاسم', 'الرقم الجامعي', 'النوع', 'الخط المسجل', 'خط الطالب', 'الباص', 'وقت الاسكان'],
              rows
            }
          ]
        },
        `supervisor_group_${safeSupervisor || 'supervisor'}_${safeTarget || 'group'}_${serviceDate}.pdf`
      );
    } catch (_error) {
      setSupervisorExportError('تعذر تصدير تقرير المجموعة. حاول مرة أخرى.');
    } finally {
      setSupervisorExportLoading(false);
    }
  }

  async function handleExportSupervisorRoutesReport() {
    setSupervisorExportError('');

    if (supervisorAttendanceRecords.length === 0) {
      setSupervisorExportError('لا توجد تسجيلات مشرفين لتصديرها حالياً.');
      return;
    }

    const routeBuckets = new Map();
    for (const record of supervisorAttendanceRecords) {
      const routeCode = String(record?.recordedRouteCode || record?.studentRouteCode || '').trim();
      const routeLabel = routeCode ? getRouteDisplayLabelByCode(routeCode) : 'بدون خط';
      const bucketKey = routeCode || '__without_route__';

      if (!routeBuckets.has(bucketKey)) {
        routeBuckets.set(bucketKey, {
          key: bucketKey,
          routeLabel: routeLabel || 'بدون خط',
          records: []
        });
      }

      routeBuckets.get(bucketKey).records.push(record);
    }

    const sections = Array.from(routeBuckets.values())
      .sort((first, second) => {
        const firstCode = first.key === '__without_route__' ? '' : first.key;
        const secondCode = second.key === '__without_route__' ? '' : second.key;

        const byCode = firstCode.localeCompare(secondCode, 'ar', { numeric: true, sensitivity: 'base' });
        if (byCode !== 0) {
          return byCode;
        }

        return first.routeLabel.localeCompare(second.routeLabel, 'ar', { sensitivity: 'base' });
      })
      .map((bucket) => {
        const bucketRows = sortNewestFirst(bucket.records).map((record, index) => {
          const busLabel = String(record?.busName || '').trim();
          const departureTime = String(record?.departureTime || '').trim();
          const busAndTimeLabel = busLabel && departureTime
            ? `${busLabel} (${departureTime})`
            : busLabel || '-';

          return [
            index + 1,
            record.fullName || '-',
            record.studentId || '-',
            record.supervisorName || '-',
            getSupervisorAttendanceTypeLabel(record.attendanceType),
            busAndTimeLabel,
            record.recordedAt ? new Date(record.recordedAt).toLocaleString('ar-EG') : '-'
          ];
        });

        return {
          title: `${bucket.routeLabel} (${bucketRows.length})`,
          headers: ['م', 'الاسم', 'الرقم الجامعي', 'المشرف', 'نوع التسجيل', 'الباص', 'وقت الاسكان'],
          rows: bucketRows
        };
      });

    const serviceDate = String(supervisorAttendanceSummary?.serviceDate || bookingDate || '').trim() || 'date';

    try {
      setSupervisorExportLoading(true);
      await exportReportAsPdf(
        {
          title: 'تقرير تسجيلات المشرفين حسب الخطوط',
          subtitleLines: [
            `تاريخ الخدمة: ${serviceDate}`,
            `إجمالي السجلات: ${supervisorAttendanceRecords.length}`,
            `عدد الخطوط: ${sections.length}`
          ],
          sections
        },
        `supervisor_routes_${serviceDate}.pdf`
      );
    } catch (_error) {
      setSupervisorExportError('تعذر تصدير تقرير الخطوط. حاول مرة أخرى.');
    } finally {
      setSupervisorExportLoading(false);
    }
  }

  function handleModalOverlayClick(event, onClose) {
    if (event.target === event.currentTarget) {
      onClose();
    }
  }

  function getStudentRouteForDay(studentRecord, dayName) {
    const daySelections = Array.isArray(studentRecord?.daySelections) ? studentRecord.daySelections : [];
    const match = daySelections.find((item) => item?.dayName === dayName);

    return {
      route: match?.route || studentRecord?.route || '',
      routeCode: match?.routeCode || studentRecord?.routeCode || ''
    };
  }

  function getStudentGenderForDay(studentRecord, dayName) {
    const daySelections = Array.isArray(studentRecord?.daySelections) ? studentRecord.daySelections : [];
    const match = daySelections.find((item) => item?.dayName === dayName);
    return String(match?.gender || studentRecord?.selectedGender || '').trim();
  }

  function getStudentReportNoteForDay(studentRecord, dayName) {
    const baseRouteName = String(studentRecord?.route || '').trim();
    const baseRouteCode = String(studentRecord?.routeCode || '').trim();
    const selected = getStudentRouteForDay(studentRecord, dayName);
    const selectedRouteCode = String(selected?.routeCode || '').trim();

    if (!selectedRouteCode || selectedRouteCode === baseRouteCode) {
      return '';
    }

    if (baseRouteName && baseRouteCode) {
      return `الخط الأساسي: ${baseRouteName} (${baseRouteCode})`;
    }

    if (baseRouteName) {
      return `الخط الأساسي: ${baseRouteName}`;
    }

    if (baseRouteCode) {
      return `الخط الأساسي: ${baseRouteCode}`;
    }

    return 'الطالب مسجل من خط مختلف';
  }

  async function handleExportDayPdf() {
    if (!selectedRoute || !selectedDay) {
      return;
    }

    const weekLabel = String(weeklyForm.weekLabel || '').trim();
    const weekRange = weeklyForm.startDate && weeklyForm.endDate
      ? `${weeklyForm.startDate} إلى ${weeklyForm.endDate}`
      : 'غير محدد';

    try {
      setPdfLoading(true);
      setPdfError('');
      await exportDayPdf(selectedRoute, selectedDay, {
        isMixedRoute: selectedRouteIsMixed,
        getGenderForDay: getStudentGenderForDay,
        getNoteForDay: getStudentReportNoteForDay,
        weekLabel: weekLabel || 'الأسبوع الحالي',
        weekRange
      });
    } catch (_error) {
      setPdfError('تعذر إنشاء ملف PDF لليوم. حاول مرة أخرى.');
    } finally {
      setPdfLoading(false);
    }
  }

  async function handleExportWeekPdf() {
    if (!selectedRoute) {
      return;
    }

    const weekLabel = String(weeklyForm.weekLabel || '').trim();
    const weekRange = weeklyForm.startDate && weeklyForm.endDate
      ? `${weeklyForm.startDate} إلى ${weeklyForm.endDate}`
      : 'غير محدد';

    try {
      setPdfLoading(true);
      setPdfError('');
      await exportWeekPdf(selectedRoute, daysSummary, {
        isMixedRoute: selectedRouteIsMixed,
        getGenderForDay: getStudentGenderForDay,
        getNoteForDay: getStudentReportNoteForDay,
        weekLabel: weekLabel || 'الأسبوع الحالي',
        weekRange
      });
    } catch (_error) {
      setPdfError('تعذر إنشاء ملف PDF للأسبوع. حاول مرة أخرى.');
    } finally {
      setPdfLoading(false);
    }
  }

  function renderAttendancePage() {
    return (
      <>
        <div className="admin-main-header" style={{ marginBottom: '0.7rem' }}>
          <div>
            <p className="admin-main-kicker">إحصائيات الحضور</p>
            <h3>متابعة الأعداد والبيانات</h3>
          </div>
          <div className="admin-main-actions">
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => void handleExportComprehensiveAttendancePdf()}
              disabled={attendanceLoading || attendanceExportLoading || routeSummary.length === 0}
            >
              {attendanceExportLoading ? 'جارٍ تجهيز التصدير...' : 'تصدير شامل'}
            </button>
          </div>
        </div>

        {attendanceLoading ? <p className="hint-text">جارٍ تحميل إحصائيات الحضور...</p> : null}
        {attendanceError ? <p className="form-error">{attendanceError}</p> : null}
        {attendanceExportError ? <p className="form-error">{attendanceExportError}</p> : null}
        {subscriptionStudentsLoading ? <p className="hint-text">جارٍ تجهيز حصر اشتراكات الأسبوعي...</p> : null}
        {subscriptionStudentsError ? <p className="form-error">{subscriptionStudentsError}</p> : null}
        {subscriptionExportError ? <p className="form-error">{subscriptionExportError}</p> : null}
        {snapshotRefreshError ? <p className="form-error">{snapshotRefreshError}</p> : null}
        {snapshotRefreshMessage ? <p className="success-text">{snapshotRefreshMessage}</p> : null}
        {snapshotGeneratedAt ? <p className="hint-text">آخر تحديث بيانات مركزية: {new Date(snapshotGeneratedAt).toLocaleString('ar-EG')}</p> : null}

        <div className="admin-grid-cards">
          <article className="admin-stat-card static">
            <h3>الإجمالي العام</h3>
            <p>إجمالي الطلبة المسجلين في الحضور</p>
            <strong>{totalRegisteredStudents}</strong>
            <span>طالب</span>
          </article>

          <article className="admin-stat-card static subscription-summary-card">
            <h3>حصر غير المسجلين</h3>
            <p>غير المسجلين هذا الأسبوع مع فصل العدد حسب نوع الاشتراك</p>
            <strong>{missingTargetNotSubmitted.length}</strong>
            <span>طالب لم يسجل</span>

            <div className="subscription-breakdown-list">
              <p>يومي: <strong>{getMissingCountForType('يومي')}</strong></p>
              <p>داخلي + أسبوعي: <strong>{getMissingCountForType('الانتقالات الداخلية + الأسبوعية')}</strong></p>
              <p>أسبوعي: <strong>{getMissingCountForType('أسبوعي')}</strong></p>
              <p>داخلية: <strong>{getMissingCountForType('الانتقالات الداخلية')}</strong></p>
            </div>

            <div className="admin-stat-card-actions">
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => openSubscriptionDetails('missing')}
                disabled={missingTargetNotSubmitted.length === 0 || subscriptionExportLoading}
              >
                عرض التفاصيل
              </button>
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => openSubscriptionExportSelector('missing')}
                disabled={missingTargetNotSubmitted.length === 0 || subscriptionExportLoading}
              >
                تصدير البيانات
              </button>
            </div>
          </article>

          <article className="admin-stat-card static subscription-summary-card">
            <h3>المسجلون (أسبوعي/داخلي)</h3>
            <p>الطلبة المسجلون من (أسبوعي + داخلي+أسبوعي + داخلية)</p>
            <strong>{weeklyTargetSubmitted.length}</strong>
            <span>طالب سجل حضور</span>

            <div className="subscription-breakdown-list">
              <p>داخلي + أسبوعي: <strong>{getSubmittedCountForType('الانتقالات الداخلية + الأسبوعية')}</strong></p>
              <p>أسبوعي: <strong>{getSubmittedCountForType('أسبوعي')}</strong></p>
              <p>داخلية: <strong>{getSubmittedCountForType('الانتقالات الداخلية')}</strong></p>
            </div>

            <div className="admin-stat-card-actions">
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => openSubscriptionDetails('submitted')}
                disabled={weeklyTargetSubmitted.length === 0 || subscriptionExportLoading}
              >
                عرض التفاصيل
              </button>
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => openSubscriptionExportSelector('submitted')}
                disabled={weeklyTargetSubmitted.length === 0 || subscriptionExportLoading}
              >
                تصدير البيانات
              </button>
            </div>
          </article>

          {routeSummary.map((routeItem) => (
            <button
              key={routeItem.routeKey}
              className="admin-stat-card route-stat-card"
              type="button"
              onClick={() => openRouteModal(routeItem.routeKey)}
            >
              <h3>{routeItem.routeName}</h3>
              <p>الكود: {routeItem.routeCode}</p>
              <strong>{routeItem.studentCount}</strong>
              <span>طالب سجّل حضور</span>
              {mixedRouteCodesSet.has(String(routeItem.routeCode || '').trim()) ? (
                (() => {
                  const { maleCount, femaleCount } = getRouteGenderCounts(routeItem);
                  return <p>شباب: {maleCount} | بنات: {femaleCount}</p>;
                })()
              ) : null}
            </button>
          ))}
        </div>

        {!attendanceLoading && routeSummary.length === 0 ? (
          <p className="hint-text">لا توجد بيانات حضور مسجلة حتى الآن لهذا الأسبوع.</p>
        ) : null}

        {attendanceModalOpen && selectedRoute ? (
          <div
            className="admin-modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="تفاصيل الحضور"
            onClick={(event) => handleModalOverlayClick(event, closeRouteModal)}
          >
            <div className="admin-modal">
              <div className="admin-modal-head">
                <h3>تفاصيل الحضور - {selectedRoute.routeName}</h3>
                <div className="admin-modal-head-actions">
                  <button className="mini-btn mini-btn-danger" type="button" disabled={routeMissingPdfLoading} onClick={() => void handleExportRouteMissingPdf()}>
                    {routeMissingPdfLoading ? 'جارٍ التجهيز...' : 'لم يسجل'}
                  </button>
                  <button className="btn btn-secondary" type="button" disabled={pdfLoading} onClick={() => void handleExportWeekPdf()}>
                    {pdfLoading ? 'جارٍ تجهيز الملف...' : 'تصدير PDF للأسبوع'}
                  </button>
                  <button className="btn btn-primary" type="button" disabled={!selectedDay || pdfLoading} onClick={() => void handleExportDayPdf()}>
                    {pdfLoading ? 'جارٍ تجهيز الملف...' : 'تصدير PDF لليوم'}
                  </button>
                  <button className="btn btn-secondary" type="button" onClick={closeRouteModal}>إغلاق</button>
                </div>
              </div>

              {pdfError ? <p className="form-error">{pdfError}</p> : null}
              {routeMissingPdfError ? <p className="form-error">{routeMissingPdfError}</p> : null}

              <div className="days-grid">
                {daysSummary.map((dayItem) => (
                  <button
                    key={dayItem.dayName}
                    type="button"
                    className={`day-pill-btn ${selectedDayName === dayItem.dayName ? 'day-pill-btn-active' : ''}`}
                    onClick={() => setSelectedDayName(dayItem.dayName)}
                  >
                    {dayItem.dayName} ({dayItem.studentCount})
                  </button>
                ))}
              </div>

              {selectedDay ? (
                (() => {
                  const maleStudents = [];
                  const femaleStudents = [];

                  if (selectedRouteIsMixed) {
                    for (const student of selectedDayStudentsSorted) {
                      const gender = getStudentGenderForDay(student, selectedDay.dayName);
                      if (gender === 'male') {
                        maleStudents.push(student);
                      } else if (gender === 'female') {
                        femaleStudents.push(student);
                      }
                    }
                  }

                  const renderStudentCards = (studentsList) => studentsList.map((student) => {
                    const dayRoute = getStudentRouteForDay(student, selectedDay.dayName);
                    const isDifferentRoute = String(dayRoute.routeCode || '').trim() !== String(selectedRoute.routeCode || '').trim();

                    return (
                      <article key={`${student.studentId || student.fullName || 'student'}-${selectedDay.dayName}`} className={`admin-student-item ${isDifferentRoute ? 'admin-student-item-flagged' : ''}`}>
                        <strong>
                          {student.fullName}
                          {isDifferentRoute ? <span className="route-warning-pill">خط مختلف</span> : null}
                        </strong>
                        <p>{student.studentId} | {student.phoneNumber}</p>
                        <p>{student.program}</p>
                        <p>خط اليوم: {dayRoute.route || '-'} ({dayRoute.routeCode || '-'})</p>
                      </article>
                    );
                  });

                  if (!selectedRouteIsMixed) {
                    return (
                      <div className="admin-students-list">
                        <h4>الطلبة المسجلين يوم {selectedDay.dayName}</h4>
                        {renderStudentCards(selectedDayStudentsSorted)}
                      </div>
                    );
                  }

                  return (
                    <div className="bookings-two-columns">
                      <div className="admin-students-list">
                        <h4>شباب ({maleStudents.length})</h4>
                        {renderStudentCards(maleStudents)}
                        {maleStudents.length === 0 ? <p className="hint-text">لا يوجد طلبة شباب في هذا اليوم.</p> : null}
                      </div>
                      <div className="admin-students-list">
                        <h4>بنات ({femaleStudents.length})</h4>
                        {renderStudentCards(femaleStudents)}
                        {femaleStudents.length === 0 ? <p className="hint-text">لا يوجد طالبات في هذا اليوم.</p> : null}
                      </div>
                    </div>
                  );
                })()
              ) : (
                <p className="hint-text">اختر يومًا لعرض الطلبة المسجلين.</p>
              )}
            </div>
          </div>
        ) : null}

        {subscriptionDetailsMode ? (
          <div
            className="admin-modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="تفاصيل اشتراكات الطلبة"
            onClick={(event) => handleModalOverlayClick(event, closeSubscriptionDetails)}
          >
            <div className="admin-modal">
              <div className="admin-modal-head">
                <h3>
                  {subscriptionDetailsMode === 'missing'
                    ? `غير المسجلين (${missingTargetNotSubmitted.length})`
                    : `المسجلون الأسبوعي/الداخلي (${weeklyTargetSubmitted.length})`}
                </h3>
                <div className="admin-modal-head-actions">
                  <button className="btn btn-secondary" type="button" onClick={closeSubscriptionDetails}>إغلاق</button>
                </div>
              </div>

              <div className="subscription-tabs-grid" role="tablist" aria-label="فئات الاشتراك">
                {getSubscriptionOrderByMode(subscriptionDetailsMode).map((subscriptionType) => {
                  const count = subscriptionDetailsMode === 'missing'
                    ? (missingBySubscriptionType.get(subscriptionType) || []).length
                    : (submittedBySubscriptionType.get(subscriptionType) || []).length;

                  return (
                    <button
                      key={subscriptionType}
                      type="button"
                      role="tab"
                      aria-selected={subscriptionDetailsTab === subscriptionType}
                      className={`subscription-tab-btn ${subscriptionDetailsTab === subscriptionType ? 'subscription-tab-btn-active' : ''}`}
                      onClick={() => setSubscriptionDetailsTab(subscriptionType)}
                    >
                      <span>{subscriptionType}</span>
                      <strong>{count}</strong>
                    </button>
                  );
                })}
              </div>

              {subscriptionDetailsMode === 'missing' ? (
                (() => {
                  const activeItems = missingBySubscriptionType.get(subscriptionDetailsTab) || [];
                  if (activeItems.length === 0) {
                    return <p className="hint-text">لا يوجد طلبة غير مسجلين في فئة {subscriptionDetailsTab} حالياً.</p>;
                  }

                  return (
                    <div className="admin-students-list">
                      <h4>{subscriptionDetailsTab} ({activeItems.length})</h4>
                      {activeItems.map((item) => {
                        const student = item.student;
                        const routeName = String(student.route || '').trim();
                        const routeCode = String(student.routeCode || '').trim();
                        const routeLabel = routeName && routeCode
                          ? `${routeName} (${routeCode})`
                          : routeName || routeCode || '-';

                        return (
                          <article key={String(student.studentId || '')} className="admin-student-item admin-student-item-flagged">
                            <strong>{student.fullName || '-'}</strong>
                            <p>{student.studentId || '-'} | {student.phoneNumber || '-'}</p>
                            <p>{student.program || '-'}</p>
                            <p>الخط: {routeLabel}</p>
                            <p>نوع الاشتراك: {student.subscriptionType || '-'}</p>
                          </article>
                        );
                      })}
                    </div>
                  );
                })()
              ) : (
                (() => {
                  const activeItems = submittedBySubscriptionType.get(subscriptionDetailsTab) || [];
                  if (activeItems.length === 0) {
                    return <p className="hint-text">لا يوجد طلبة مسجلون في فئة {subscriptionDetailsTab} حالياً.</p>;
                  }

                  return (
                    <div className="admin-students-list">
                      <h4>{subscriptionDetailsTab} ({activeItems.length})</h4>
                      {activeItems.map((item) => {
                        const student = item.student;
                        const attendanceRecord = item.attendanceRecord;
                        const { daysLabel, routesLabel } = getAttendanceDaysAndRoutes(attendanceRecord);

                        return (
                          <article key={String(student.studentId || '')} className="admin-student-item">
                            <strong>{student.fullName || '-'}</strong>
                            <p>{student.studentId || '-'} | {student.phoneNumber || '-'}</p>
                            <p>{student.program || '-'}</p>
                            <p>نوع الاشتراك: {student.subscriptionType || '-'}</p>
                            <p>الأيام: {daysLabel}</p>
                            <p>الخطوط: {routesLabel}</p>
                          </article>
                        );
                      })}
                    </div>
                  );
                })()
              )}
            </div>
          </div>
        ) : null}

        {subscriptionExportModalOpen ? (
          <div
            className="admin-modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="اختيار نوع بيانات التصدير"
            onClick={(event) => handleModalOverlayClick(event, closeSubscriptionExportSelector)}
          >
            <div className="admin-modal">
              <div className="admin-modal-head">
                <h3>اختيار نوع البيانات للتصدير</h3>
                <div className="admin-modal-head-actions">
                  <button className="btn btn-secondary" type="button" onClick={closeSubscriptionExportSelector} disabled={subscriptionExportLoading}>إغلاق</button>
                </div>
              </div>

              <p className="hint-text">
                {subscriptionExportMode === 'missing'
                  ? 'اختر فئة من غير المسجلين لتصديرها.'
                  : 'اختر فئة من المسجلين لتصديرها.'}
              </p>

              {subscriptionExportError ? <p className="form-error">{subscriptionExportError}</p> : null}

              <div className="subscription-tabs-grid" role="tablist" aria-label="فئات التصدير">
                {getSubscriptionOrderByMode(subscriptionExportMode).map((subscriptionType) => {
                  const count = subscriptionExportMode === 'missing'
                    ? (missingBySubscriptionType.get(subscriptionType) || []).length
                    : (submittedBySubscriptionType.get(subscriptionType) || []).length;

                  return (
                    <button
                      key={`export-${subscriptionType}`}
                      type="button"
                      className="subscription-tab-btn"
                      onClick={() => void handleExportSubscriptionTypePdf(subscriptionType)}
                      disabled={subscriptionExportLoading || count === 0}
                    >
                      <span>{subscriptionType}</span>
                      <strong>{count}</strong>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}
      </>
    );
  }

  function renderSupervisorAttendancePage() {
    const byType = supervisorAttendanceSummary?.byType || {};

    return (
      <>
        <div className="admin-main-header" style={{ marginBottom: '0.7rem' }}>
          <div>
            <p className="admin-main-kicker">تسجيلات المشرفين</p>
            <h3>سجل الحضور اليومي</h3>
          </div>
          <div className="admin-main-actions">
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => void handleExportSupervisorRoutesReport()}
              disabled={supervisorExportLoading || supervisorAttendanceRecords.length === 0}
            >
              {supervisorExportLoading ? 'جارٍ تجهيز التقرير...' : 'تصدير تقرير كل الخطوط'}
            </button>
          </div>
        </div>

        {supervisorExportError ? <p className="form-error">{supervisorExportError}</p> : null}

        <div className="admin-grid-cards">
          <article className="admin-stat-card static">
            <h3>إجمالي التسجيلات</h3>
            <p>اليوم: {supervisorAttendanceSummary?.serviceDate || bookingDate || '-'}</p>
            <strong>{Number(supervisorAttendanceSummary?.total || 0)}</strong>
            <span>عملية اسكان</span>
          </article>
          <article className="admin-stat-card static">
            <h3>ذهاب</h3>
            <p>تسجيلات الذهاب</p>
            <strong>{Number(byType.going || 0)}</strong>
            <span>عملية</span>
          </article>
          <article className="admin-stat-card static">
            <h3>عودة</h3>
            <p>تسجيلات العودة</p>
            <strong>{Number(byType.return || 0)}</strong>
            <span>عملية</span>
          </article>
          <article className="admin-stat-card static">
            <h3>باص بدري</h3>
            <p>تسجيلات البدري</p>
            <strong>{Number(byType.early_bus || 0)}</strong>
            <span>عملية</span>
          </article>
          <article className="admin-stat-card static">
            <h3>باص متأخر</h3>
            <p>تسجيلات المتأخر</p>
            <strong>{Number(byType.late_bus || 0)}</strong>
            <span>عملية</span>
          </article>
        </div>

        <div className="admin-students-list" style={{ marginTop: '0.65rem' }}>
          <h4>كروت التسجيلات حسب المشرف والنوع</h4>
          <p className="hint-text">اضغط على أي كارت لعرض جميع حضور الطلاب داخل نفس المجموعة.</p>

          {supervisorGroupedCards.length === 0 ? (
            <p className="hint-text">لا توجد تسجيلات مشرفين محفوظة لهذا اليوم.</p>
          ) : null}

          {supervisorGroupedCards.length > 0 ? (
            <div className="admin-grid-cards supervisor-attendance-cards-grid">
              {supervisorGroupedCards.map((group) => (
                <button
                  key={group.key}
                  type="button"
                  className="admin-stat-card supervisor-group-card"
                  onClick={() => setSelectedSupervisorGroup(group)}
                >
                  <h3>{group.supervisorName}</h3>
                  <p>النوع: {getSupervisorAttendanceTypeLabel(group.attendanceType)}</p>
                  <p>{group.targetLabel}</p>
                  <strong>{group.count}</strong>
                  <span>تسجيل</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {selectedSupervisorGroup ? (
          <div
            className="admin-modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="تفاصيل تسجيلات المجموعة"
            onClick={(event) => handleModalOverlayClick(event, closeSupervisorGroupDetails)}
          >
            <div className="admin-modal">
              <div className="admin-modal-head">
                <div>
                  <h3>{selectedSupervisorGroup.supervisorName}</h3>
                  <p className="hint-text">النوع: {getSupervisorAttendanceTypeLabel(selectedSupervisorGroup.attendanceType)} | {selectedSupervisorGroup.targetLabel}</p>
                </div>
                <div className="admin-modal-head-actions">
                  <button
                    className="btn btn-primary"
                    type="button"
                    onClick={() => void handleExportSupervisorGroupPdf(selectedSupervisorGroup)}
                    disabled={supervisorExportLoading || selectedSupervisorGroup.count === 0}
                  >
                    {supervisorExportLoading ? 'جارٍ التصدير...' : 'تصدير تقرير هذا الخط'}
                  </button>
                  <button className="btn btn-secondary" type="button" onClick={closeSupervisorGroupDetails}>إغلاق</button>
                </div>
              </div>

              <p className="hint-text">إجمالي تسجيلات المجموعة: {selectedSupervisorGroup.count}</p>

              <div className="admin-students-list">
                {selectedSupervisorGroup.records.map((record, index) => (
                  <article key={`${record.id || record.studentId || 'record'}-${index}`} className="admin-student-item">
                    <strong>{record.fullName || '-'}</strong>
                    <p>ID: {record.studentId || '-'}</p>
                    <p>النوع: {getSupervisorAttendanceTypeLabel(record.attendanceType)}</p>
                    {record.busName ? <p>الباص: {record.busName} {record.departureTime ? `| التحرك: ${record.departureTime}` : ''}</p> : null}
                    <p>الخط المسجل: {getRouteDisplayLabelFromRecord(record, 'recordedRouteCode') || '-'} | خط الطالب: {getRouteDisplayLabelFromRecord(record, 'studentRouteCode') || '-'}</p>
                    <p>وقت الاسكان: {record.recordedAt ? new Date(record.recordedAt).toLocaleString('ar-EG') : '-'}</p>
                  </article>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </>
    );
  }

  function renderScheduleManagementPage(bookingType) {
    const title = bookingType === 'early' ? 'إدارة الباص البدري' : 'إدارة الباص المتأخر';
    const list = bookingType === 'early' ? earlySchedules : lateSchedules;
    const formState = bookingType === 'early' ? earlyForm : lateForm;
    const setFormState = bookingType === 'early' ? setEarlyForm : setLateForm;

    return (
      <>
        <h3>{title}</h3>
        {scheduleLoading ? <p className="hint-text">جارٍ تحميل الباصات...</p> : null}
        {scheduleError ? <p className="form-error">{scheduleError}</p> : null}

        <div className="admin-form-grid">
          <label className="field-label" htmlFor={`${bookingType}-valid-from`}>
            <i className="fa-solid fa-calendar-plus" aria-hidden="true" /> بداية التفعيل
          </label>
          <input
            id={`${bookingType}-valid-from`}
            className="field-input"
            type="date"
            value={formState.validFrom}
            onChange={(event) => setFormState((previous) => ({ ...previous, validFrom: event.target.value }))}
          />

          <label className="field-label" htmlFor={`${bookingType}-valid-to`}>
            <i className="fa-solid fa-calendar-minus" aria-hidden="true" /> نهاية التفعيل
          </label>
          <input
            id={`${bookingType}-valid-to`}
            className="field-input"
            type="date"
            value={formState.validTo}
            onChange={(event) => setFormState((previous) => ({ ...previous, validTo: event.target.value }))}
          />

          <label className="field-label" htmlFor={`${bookingType}-name`}>
            <i className="fa-solid fa-bus" aria-hidden="true" /> اسم الباص
          </label>
          <input
            id={`${bookingType}-name`}
            className="field-input"
            type="text"
            value={formState.busName}
            onChange={(event) => setFormState((previous) => ({ ...previous, busName: event.target.value }))}
            placeholder="مثال: باص 7"
          />

          <label className="field-label" htmlFor={`${bookingType}-route`}>
            <i className="fa-solid fa-route" aria-hidden="true" /> اسم الخط
          </label>
          <input
            id={`${bookingType}-route`}
            className="field-input"
            type="text"
            value={formState.routeName}
            onChange={(event) => setFormState((previous) => ({ ...previous, routeName: event.target.value }))}
            placeholder="مثال: سموحة"
          />

          <label className="field-label" htmlFor={`${bookingType}-time`}>
            <i className="fa-solid fa-clock" aria-hidden="true" /> وقت التحرك
          </label>
          <input
            id={`${bookingType}-time`}
            className="field-input"
            type="time"
            value={formState.departureTime}
            onChange={(event) => setFormState((previous) => ({ ...previous, departureTime: event.target.value }))}
          />

          <label className="field-label" htmlFor={`${bookingType}-booking-start-time`}>
            <i className="fa-solid fa-hourglass-start" aria-hidden="true" /> وقت بداية الحجز
          </label>
          <input
            id={`${bookingType}-booking-start-time`}
            className="field-input"
            type="time"
            value={formState.bookingStartTime}
            onChange={(event) => setFormState((previous) => ({ ...previous, bookingStartTime: event.target.value }))}
          />

          <label className="field-label" htmlFor={`${bookingType}-booking-end-time`}>
            <i className="fa-solid fa-hourglass-end" aria-hidden="true" /> وقت نهاية الحجز
          </label>
          <input
            id={`${bookingType}-booking-end-time`}
            className="field-input"
            type="time"
            value={formState.bookingEndTime}
            onChange={(event) => setFormState((previous) => ({ ...previous, bookingEndTime: event.target.value }))}
          />

          <label className="field-label" htmlFor={`${bookingType}-start-offset`}>
            <i className="fa-solid fa-arrow-left-long" aria-hidden="true" /> يوم بداية الحجز
          </label>
          <select
            id={`${bookingType}-start-offset`}
            className="field-input"
            value={String(formState.bookingStartOffsetDays)}
            onChange={(event) => setFormState((previous) => ({ ...previous, bookingStartOffsetDays: Number(event.target.value) }))}
          >
            <option value="-1">اليوم السابق</option>
            <option value="0">نفس اليوم</option>
          </select>

          <label className="field-label" htmlFor={`${bookingType}-end-offset`}>
            <i className="fa-solid fa-arrow-right-long" aria-hidden="true" /> يوم نهاية الحجز
          </label>
          <select
            id={`${bookingType}-end-offset`}
            className="field-input"
            value={String(formState.bookingEndOffsetDays)}
            onChange={(event) => setFormState((previous) => ({ ...previous, bookingEndOffsetDays: Number(event.target.value) }))}
          >
            <option value="-1">اليوم السابق</option>
            <option value="0">نفس اليوم</option>
          </select>

          <div className="admin-full-row">
            <p className="field-label"><i className="fa-solid fa-repeat" aria-hidden="true" /> أيام تكرار الباص</p>
            <div className="days-grid">
              {WEEK_DAYS.map((dayName) => (
                <label className="day-pill" key={`${bookingType}-${dayName}`}>
                  <input
                    type="checkbox"
                    checked={formState.activeDays.includes(dayName)}
                    onChange={() => toggleDaysSelection(setFormState, dayName)}
                  />
                  <span>{dayName}</span>
                </label>
              ))}
            </div>
          </div>

          <label className="field-label" htmlFor={`${bookingType}-cap`}>
            <i className="fa-solid fa-chair" aria-hidden="true" /> السعة
          </label>
          <input
            id={`${bookingType}-cap`}
            className="field-input"
            type="number"
            min="1"
            value={formState.capacity}
            onChange={(event) => setFormState((previous) => ({ ...previous, capacity: event.target.value }))}
            placeholder="مثال: 45"
          />

          <div className="hero-actions admin-full-row">
            <button className="btn btn-primary" type="button" onClick={() => handleCreateSchedule(bookingType)} disabled={scheduleSubmitLoading}>
              {scheduleSubmitLoading ? 'جارٍ الحفظ...' : 'إضافة الباص'}
            </button>
          </div>
        </div>

        {scheduleSubmitMessage ? <p className="success-text">{scheduleSubmitMessage}</p> : null}
        {scheduleSubmitError ? <p className="form-error">{scheduleSubmitError}</p> : null}

        <div className="bus-list">
          {list.map((schedule) => (
            <article key={schedule.id} className="bus-card">
              <div>
                <h3>🚌 {schedule.busName || 'بدون اسم'}</h3>
                <p>الحالة: {schedule.isActive ? 'مفعل' : 'معطل'}</p>
                <p>النوع: {bookingType === 'early' ? 'بدري' : 'متأخر'} | التحرك: {schedule.departureTime || '-'}</p>
                <p>أيام التشغيل: {Array.isArray(schedule.activeDays) ? schedule.activeDays.join(' - ') : '-'}</p>
                <p>نافذة الحجز: {schedule.bookingStartOffsetDays === -1 ? 'اليوم السابق' : 'نفس اليوم'} {schedule.bookingStartTime || '--:--'} إلى {schedule.bookingEndOffsetDays === -1 ? 'اليوم السابق' : 'نفس اليوم'} {schedule.bookingEndTime || '--:--'}</p>
                <p>فترة التفعيل: {schedule.validFrom || '-'} إلى {schedule.validTo || '-'}</p>
                <p>السعة: {schedule.capacity || 0} | المحجوز: {schedule.bookedCount || 0}</p>
              </div>

              <div className="bus-card-actions">
                <button className="mini-btn mini-btn-neutral" type="button" onClick={() => openEditSchedule(schedule)}>تعديل</button>
                <button className="mini-btn mini-btn-danger" type="button" onClick={() => handleDeleteSchedule(schedule.id)}>حذف</button>
                <button className="mini-btn mini-btn-success" type="button" onClick={() => handleToggleSchedule(schedule)}>
                  {schedule.isActive ? 'تعطيل' : 'تفعيل'}
                </button>
              </div>
            </article>
          ))}
          {list.length === 0 ? <p className="hint-text">لا يوجد باصات مضافة حالياً.</p> : null}
        </div>
      </>
    );
  }

  function renderBookingsPage() {
    return (
      <>
        <label className="field-label" htmlFor="booking-date-admin">
          <i className="fa-solid fa-calendar-day" aria-hidden="true" /> تاريخ الحجوزات
        </label>
        <input
          id="booking-date-admin"
          className="field-input"
          type="date"
          value={bookingDate}
          onChange={(event) => setBookingDate(event.target.value)}
        />

        {bookingLoading ? <p className="hint-text">جارٍ تحميل بيانات الحجوزات...</p> : null}
        {bookingError ? <p className="form-error">{bookingError}</p> : null}

        <div className="bookings-two-columns">
          <div className="admin-detail-panel">
            <h3>باص بدري</h3>
            <div className="bus-list">
              {bookingEarlySchedules.map((schedule) => (
                <button
                  key={schedule.id}
                  type="button"
                  className="bus-card"
                  onClick={() => openBookingStudentsModal(schedule)}
                >
                  <div>
                    <h3>🚌 {schedule.busName || 'بدون اسم'}</h3>
                    <p>{schedule.routeName || '-'} | {schedule.departureTime || '-'}</p>
                    <p>عدد الطلبة: {schedule.bookedCount || 0}</p>
                  </div>
                </button>
              ))}
              {bookingEarlySchedules.length === 0 ? <p className="hint-text">لا توجد حجوزات بدري في هذا اليوم.</p> : null}
            </div>
          </div>

          <div className="admin-detail-panel">
            <h3>باص متأخر</h3>
            <div className="bus-list">
              {bookingLateSchedules.map((schedule) => (
                <button
                  key={schedule.id}
                  type="button"
                  className="bus-card"
                  onClick={() => openBookingStudentsModal(schedule)}
                >
                  <div>
                    <h3>🚌 {schedule.busName || 'بدون اسم'}</h3>
                    <p>{schedule.routeName || '-'} | {schedule.departureTime || '-'}</p>
                    <p>عدد الطلبة: {schedule.bookedCount || 0}</p>
                  </div>
                </button>
              ))}
              {bookingLateSchedules.length === 0 ? <p className="hint-text">لا توجد حجوزات متأخر في هذا اليوم.</p> : null}
            </div>
          </div>
        </div>

        {!bookingLoading && bookingEarlySchedules.length === 0 && bookingLateSchedules.length === 0 ? (
          <p className="hint-text">لا توجد حجوزات على أي باص في هذا اليوم.</p>
        ) : null}

        {bookingStudentsModalOpen && selectedBookingSchedule ? (
          <div
            className="admin-modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="تفاصيل طلبة الحجز"
            onClick={(event) => handleModalOverlayClick(event, closeBookingStudentsModal)}
          >
            <div className="admin-modal">
              <div className="admin-modal-head">
                <h3>تفاصيل الطلبة - {selectedBookingSchedule.busName}</h3>
                <div className="admin-modal-head-actions">
                  <button className="btn btn-primary" type="button" onClick={() => void handleExportBookingStudentsPdf()} disabled={bookingPdfLoading}>
                    {bookingPdfLoading ? 'جارٍ تجهيز التصدير...' : 'تصدير بيانات الباص PDF'}
                  </button>
                  <button className="btn btn-secondary" type="button" onClick={closeBookingStudentsModal}>إغلاق</button>
                </div>
              </div>

              <p className="hint-text">{selectedBookingSchedule.routeName || '-'} | {selectedBookingSchedule.departureTime || '-'}</p>
              {bookingPdfError ? <p className="form-error">{bookingPdfError}</p> : null}

              <div className="admin-students-list">
                {selectedBookingStudentsSorted.map((booking) => (
                  <article key={booking.id} className="admin-student-item">
                    <strong>{booking.fullName}</strong>
                    <p>{booking.studentId} | {booking.phoneNumber}</p>
                    <p>{booking.program}</p>
                    <p>الخط الأساسي: {booking.route || '-'}{booking.routeCode ? ` (${booking.routeCode})` : ''}</p>
                  </article>
                ))}
                {selectedBookingStudentsSorted.length === 0 ? <p className="hint-text">لا يوجد طلبة على هذا الباص.</p> : null}
              </div>
            </div>
          </div>
        ) : null}
      </>
    );
  }

  function renderGeneralAnalyticsPage() {
    const topDay = dayDistributionRows[0] || null;
    const topRoute = topRoutesRows[0] || null;
    const topBus = topBusesRows[0] || null;
    const attendanceDonutValue = Math.max(0, Math.min(100, Number(attendanceCoverageRate || 0)));
    const bookingDonutValue = Math.max(0, Math.min(100, Number(bookingCapacitySummary.occupancyRate || 0)));
    const dayPeak = Number(dayDistributionRows[0]?.count || 0);

    const dayBars = dayDistributionRows.slice(0, 6).map((item) => ({
      ...item,
      ratio: dayPeak > 0 ? Number(((item.count / dayPeak) * 100).toFixed(1)) : 0
    }));
    const dataIntegrityStatus = dataCompletenessRate >= 95 ? 'ممتاز' : dataCompletenessRate >= 85 ? 'جيد' : 'يحتاج تحسين';
    const bookingBalanceGap = Math.abs(Number(bookingTypePerformance.early.occupancy || 0) - Number(bookingTypePerformance.late.occupancy || 0));

    return (
      <>
        <section className="analytics-hero-banner" aria-label="ملخص سريع للتحليلات">
          <div>
            <p className="analytics-hero-kicker">مركز التحليلات الذكي</p>
            <h3>قراءة تشغيلية دقيقة لحظية</h3>
            <p className="analytics-hero-text">
              لوحتك تعرض الآن نسب الأداء، التوازن بين الخطوط والباصات، وجودة البيانات بشكل يساعدك تاخد قرار سريع.
            </p>
          </div>
          <div className="analytics-hero-chips">
            <span className="analytics-chip">الأسبوع: {weeklyForm.weekLabel || 'الحالي'}</span>
            <span className="analytics-chip">فترة التحليل: {weeklyWindowLabel}</span>
            <span className="analytics-chip">تاريخ الحجوزات: {bookingDate || '-'}</span>
            <span className="analytics-chip">اكتمال البيانات: {dataCompletenessRate}%</span>
          </div>
        </section>

        <div className="admin-main-header" style={{ marginBottom: '0.7rem' }}>
          <div>
            <p className="admin-main-kicker">التحليلات</p>
            <h3>إحصائيات عامة</h3>
          </div>
          <div className="admin-main-actions" style={{ gap: '0.45rem', flexWrap: 'wrap' }}>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => void handleExportGeneralAnalyticsPdf('all')}
              disabled={generalAnalyticsExportLoading}
            >
              {generalAnalyticsExportLoading ? 'جارٍ التصدير...' : 'تصدير التقرير الشامل'}
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => void handleExportGeneralAnalyticsPdf('attendance')}
              disabled={generalAnalyticsExportLoading}
            >
              تصدير تحليل الحضور
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => void handleExportGeneralAnalyticsPdf('bookings')}
              disabled={generalAnalyticsExportLoading}
            >
              تصدير تحليل الحجوزات
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => void handleExportGeneralAnalyticsPdf('students')}
              disabled={generalAnalyticsExportLoading}
            >
              تصدير تحليل الطلاب
            </button>
          </div>
        </div>

        {generalAnalyticsExportError ? <p className="form-error">{generalAnalyticsExportError}</p> : null}
        {snapshotGeneratedAt ? <p className="hint-text">آخر تحديث تحليلات: {new Date(snapshotGeneratedAt).toLocaleString('ar-EG')}</p> : null}

        <section className="analytics-kpi-grid" aria-label="مؤشرات تشغيلية دقيقة">
          <article className="analytics-kpi-card">
            <p>التوازن بين بدري/متأخر</p>
            <strong>{bookingBalanceGap}%</strong>
            <span>الفارق في الإشغال</span>
          </article>
          <article className="analytics-kpi-card">
            <p>هيمنة أعلى 3 خطوط</p>
            <strong>{routeConcentrationMetrics.top3Share}%</strong>
            <span>من إجمالي الحضور</span>
          </article>
          <article className="analytics-kpi-card">
            <p>جودة البيانات</p>
            <strong>{dataIntegrityStatus}</strong>
            <span>{dataCompletenessRate}% اكتمال</span>
          </article>
          <article className="analytics-kpi-card">
            <p>تركيبة الحضور</p>
            <strong>{advancedAttendanceMetrics.maleRate}% / {advancedAttendanceMetrics.femaleRate}%</strong>
            <span>ذكور / إناث</span>
          </article>
        </section>

        <section className="analytics-visual-grid" aria-label="رسوم التحليلات العامة">
          <article className="analytics-visual-card">
            <h4>مؤشر تغطية الحضور</h4>
            <div className="analytics-donut-wrap">
              <div className="analytics-donut" style={{ '--analytics-percent': `${attendanceDonutValue}%` }}>
                <span>{attendanceDonutValue}%</span>
              </div>
              <p>المقارنة بين عدد الطلاب الكلي وعدد من سجل حضورًا.</p>
            </div>
          </article>

          <article className="analytics-visual-card">
            <h4>مؤشر إشغال المقاعد</h4>
            <div className="analytics-donut-wrap">
              <div className="analytics-donut analytics-donut-secondary" style={{ '--analytics-percent': `${bookingDonutValue}%` }}>
                <span>{bookingDonutValue}%</span>
              </div>
              <p>قياس فعالية توزيع الباصات في تاريخ الحجز الحالي.</p>
            </div>
          </article>

          <article className="analytics-visual-card analytics-bars-card">
            <h4>أقوى أيام الأسبوع حضورًا</h4>
            {dayBars.length === 0 ? <p className="hint-text">لا توجد بيانات أيام لعرض الرسم.</p> : null}
            {dayBars.length > 0 ? (
              <div className="analytics-bars-list">
                {dayBars.map((item) => (
                  <div key={`day-bar-${item.dayName}`} className="analytics-bar-row">
                    <div className="analytics-bar-label">
                      <span>{item.dayName}</span>
                      <strong>{item.count}</strong>
                    </div>
                    <div className="analytics-bar-track" role="img" aria-label={`${item.dayName}: ${item.count}`}>
                      <div className="analytics-bar-fill" style={{ width: `${item.ratio}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </article>

        </section>

        <div className="admin-grid-cards">
          <article className="admin-stat-card static">
            <h3>تغطية الحضور</h3>
            <p>نسبة الطلاب الذين سجلوا حضورًا من إجمالي البيانات</p>
            <strong>{attendanceCoverageRate}%</strong>
            <span>{totalRegisteredStudents} / {totalStudentsCount}</span>
          </article>

          <article className="admin-stat-card static">
            <h3>إشغال المقاعد</h3>
            <p>معدل الإشغال الفعلي في تاريخ الحجز الحالي</p>
            <strong>{bookingCapacitySummary.occupancyRate}%</strong>
            <span>{bookingCapacitySummary.totalBooked} محجوز من {bookingCapacitySummary.totalCapacity}</span>
          </article>

          <article className="admin-stat-card static">
            <h3>غير المسجلين</h3>
            <p>الطلاب المستهدفون الذين لم يسجلوا حتى الآن</p>
            <strong>{missingTargetNotSubmitted.length}</strong>
            <span>طالب</span>
          </article>

          <article className="admin-stat-card static">
            <h3>قائد الأسبوع</h3>
            <p>{topRoute ? `${topRoute.routeName} (${topRoute.routeCode})` : 'لا توجد بيانات خطوط بعد'}</p>
            <strong>{topRoute ? topRoute.students : 0}</strong>
            <span>أعلى عدد حضور</span>
          </article>

          <article className="admin-stat-card static">
            <h3>اليوم الأعلى حضورًا</h3>
            <p>{topDay ? topDay.dayName : 'لا توجد بيانات أيام بعد'}</p>
            <strong>{topDay ? topDay.count : 0}</strong>
            <span>تسجيلات يومية</span>
          </article>

          <article className="admin-stat-card static">
            <h3>أفضل باص إشغالًا</h3>
            <p>{topBus ? `${topBus.busName} (${topBus.bookingType})` : 'لا توجد بيانات حجوزات بعد'}</p>
            <strong>{topBus ? `${topBus.occupancy}%` : '0%'}</strong>
            <span>{topBus ? `${topBus.booked}/${topBus.capacity}` : '0/0'}</span>
          </article>

          <article className="admin-stat-card static">
            <h3>اكتمال البيانات</h3>
            <p>الهاتف + البرنامج + كود الخط</p>
            <strong>{dataCompletenessRate}%</strong>
            <span>{dataIntegrityStatus}</span>
          </article>

          <article className="admin-stat-card static">
            <h3>متوسط إشغال الباص</h3>
            <p>متوسط محسوب من توزيع المقاعد</p>
            <strong>{bookingCapacitySummary.occupancyRate}%</strong>
            <span>بدري: {bookingTypePerformance.early.occupancy}% | متأخر: {bookingTypePerformance.late.occupancy}%</span>
          </article>
        </div>

        <article className="admin-detail-panel" style={{ marginTop: '1rem' }}>
          <h3>الحجز النهائي لكل الباصات (مسجل من أصل)</h3>
          <div className="bookings-two-columns">
            <div>
              <h4>الباص البدري</h4>
              {bookingCoverageByBusRows.early.length === 0 ? <p className="hint-text">لا توجد باصات بدري في التاريخ الحالي.</p> : null}
              {bookingCoverageByBusRows.early.length > 0 ? (
                <div className="admin-students-list">
                  {bookingCoverageByBusRows.early.map((item, index) => (
                    <article key={`final-early-${item.id}-${index}`} className="admin-student-item">
                      <strong>{index + 1}. {item.busName}</strong>
                      <p>{item.routeName} | التحرك: {item.departureTime}</p>
                      <p>الحجز: {item.booked} من أصل {item.capacity} ({item.occupancy}%)</p>
                      <p>المتبقي: {item.unbooked}</p>
                    </article>
                  ))}
                </div>
              ) : null}
            </div>

            <div>
              <h4>الباص المتأخر</h4>
              {bookingCoverageByBusRows.late.length === 0 ? <p className="hint-text">لا توجد باصات متأخر في التاريخ الحالي.</p> : null}
              {bookingCoverageByBusRows.late.length > 0 ? (
                <div className="admin-students-list">
                  {bookingCoverageByBusRows.late.map((item, index) => (
                    <article key={`final-late-${item.id}-${index}`} className="admin-student-item">
                      <strong>{index + 1}. {item.busName}</strong>
                      <p>{item.routeName} | التحرك: {item.departureTime}</p>
                      <p>الحجز: {item.booked} من أصل {item.capacity} ({item.occupancy}%)</p>
                      <p>المتبقي: {item.unbooked}</p>
                    </article>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </article>

        <article className="admin-detail-panel" style={{ marginTop: '1rem' }}>
          <h3>الحضور النهائي لكل الخطوط (مسجل من أصل)</h3>
          {attendanceCoverageByRouteRows.length === 0 ? <p className="hint-text">لا توجد بيانات حضور كافية لعرض تغطية الخطوط.</p> : null}
          {attendanceCoverageByRouteRows.length > 0 ? (
            <div className="admin-students-list analytics-route-inline-grid">
              {attendanceCoverageByRouteRows.map((item, index) => (
                <article key={`coverage-route-${item.routeName}-${index}`} className="admin-student-item analytics-route-card">
                  <strong>{index + 1}. {item.routeName}{item.routeCode ? ` (${item.routeCode})` : ''}</strong>
                  <p>إجمالي الحضور: {item.attendedStudents} من أصل {item.totalStudents} ({item.coverageRate}%)</p>
                  <p>غير مسجلين في الحضور: {item.gap}</p>
                </article>
              ))}
            </div>
          ) : null}
        </article>

      </>
    );
  }

  function renderWeeklyPage() {
    return (
      <>
        <h3>إضافة/تعديل الأسبوع الحالي</h3>
        {weeklyLoading ? <p className="hint-text">جارٍ تحميل أو حفظ إعدادات الأسبوع...</p> : null}
        {weeklyError ? <p className="form-error">{weeklyError}</p> : null}
        {weeklyMessage ? <p className="success-text">{weeklyMessage}</p> : null}

        <div className="admin-form-grid">
          <label className="field-label" htmlFor="week-label">
            <i className="fa-solid fa-tag" aria-hidden="true" /> عنوان الأسبوع
          </label>
          <input
            id="week-label"
            className="field-input"
            type="text"
            value={weeklyForm.weekLabel}
            onChange={(event) => setWeeklyForm((previous) => ({ ...previous, weekLabel: event.target.value }))}
            placeholder="مثال: أسبوع 11 - 17 أبريل"
          />

          <label className="field-label" htmlFor="week-start">
            <i className="fa-solid fa-calendar-plus" aria-hidden="true" /> بداية الأسبوع
          </label>
          <input
            id="week-start"
            className="field-input"
            type="date"
            value={weeklyForm.startDate}
            onChange={(event) => setWeeklyForm((previous) => ({ ...previous, startDate: event.target.value }))}
          />

          <label className="field-label" htmlFor="week-end">
            <i className="fa-solid fa-calendar-minus" aria-hidden="true" /> نهاية الأسبوع
          </label>
          <input
            id="week-end"
            className="field-input"
            type="date"
            value={weeklyForm.endDate}
            onChange={(event) => setWeeklyForm((previous) => ({ ...previous, endDate: event.target.value }))}
          />

          <label className="field-label" htmlFor="week-close">
            <i className="fa-solid fa-stopwatch" aria-hidden="true" /> تاريخ ووقت غلق التسجيل
          </label>
          <input
            id="week-close"
            className="field-input"
            type="datetime-local"
            value={weeklyForm.closesAt}
            onChange={(event) => setWeeklyForm((previous) => ({ ...previous, closesAt: event.target.value }))}
          />

          <label className="field-label" htmlFor="week-open-toggle">
            <i className="fa-solid fa-toggle-on" aria-hidden="true" /> حالة الأسبوع
          </label>
          <label className="day-pill" id="week-open-toggle">
            <input
              type="checkbox"
              checked={weeklyForm.isOpen}
              onChange={(event) => setWeeklyForm((previous) => ({ ...previous, isOpen: event.target.checked }))}
            />
            <span>{weeklyForm.isOpen ? 'مفتوح للتسجيل' : 'مغلق'}</span>
          </label>

          <div className="admin-full-row">
            <p className="field-label"><i className="fa-solid fa-list-check" aria-hidden="true" /> أيام الأسبوع المسموح بها</p>
            <div className="days-grid">
              {WEEK_DAYS.map((dayName) => (
                <label className="day-pill" key={dayName}>
                  <input
                    type="checkbox"
                    checked={weeklyForm.openDays.includes(dayName)}
                    onChange={() => toggleWeeklyDay(dayName)}
                  />
                  <span>{dayName}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="hero-actions admin-full-row">
            <button className="btn btn-primary" type="button" onClick={handleSaveWeek} disabled={weeklyLoading}>حفظ الأسبوع</button>
            <button className="btn btn-logout" type="button" onClick={handleDeleteWeek} disabled={weeklyLoading}>حذف الأسبوع الحالي</button>
          </div>
        </div>
      </>
    );
  }

  function renderSettingsPage() {
    return (
      <>
        <h3>إعدادات سجلات الحضور</h3>
        <p className="hint-text">من هنا تقدر تمسح سجل الحضور في نهاية كل أسبوع أو يدويًا في أي وقت.</p>

        {settingsLoading ? <p className="hint-text">جارٍ تنفيذ العملية...</p> : null}
        {settingsError ? <p className="form-error">{settingsError}</p> : null}
        {settingsMessage ? <p className="success-text">{settingsMessage}</p> : null}

        <div className="admin-form-grid">
          <div className="admin-full-row">
            <p className="hint-text">الإعدادات التالية هي المصدر الوحيد للتحكم في الحجز للطالب بدون أي تاريخ خدمة يدوي.</p>
            <p className="field-label"><i className="fa-solid fa-bus" aria-hidden="true" /> نوع الحجز المفتوح حاليًا</p>
            <div className="days-grid">
              <label className="day-pill">
                <input
                  type="checkbox"
                  checked={bookingControlForm.earlyEnabled}
                  onChange={(event) => setBookingControlForm((previous) => ({
                    ...previous,
                    earlyEnabled: event.target.checked
                  }))}
                  disabled={settingsLoading}
                />
                <span>الباص البدري</span>
              </label>
              <label className="day-pill">
                <input
                  type="checkbox"
                  checked={bookingControlForm.lateEnabled}
                  onChange={(event) => setBookingControlForm((previous) => ({
                    ...previous,
                    lateEnabled: event.target.checked
                  }))}
                  disabled={settingsLoading}
                />
                <span>الباص المتأخر</span>
              </label>
              <label className="day-pill">
                <input
                  type="checkbox"
                  checked={bookingControlForm.autoCleanupOldBookings}
                  onChange={(event) => setBookingControlForm((previous) => ({
                    ...previous,
                    autoCleanupOldBookings: event.target.checked
                  }))}
                  disabled={settingsLoading}
                />
                <span>حذف تلقائي لحجوزات الأيام السابقة</span>
              </label>
            </div>
            <div className="hero-actions" style={{ marginTop: '0.5rem' }}>
              <button className="btn btn-primary" type="button" onClick={() => void handleSaveBookingControlSettings()} disabled={settingsLoading}>
                حفظ إعدادات الحجز الحالية
              </button>
              <button className="btn btn-logout" type="button" onClick={() => void handleResetBusBookingsOnly('early')} disabled={settingsLoading}>
                تصفير عداد الباص البدري
              </button>
              <button className="btn btn-logout" type="button" onClick={() => void handleResetBusBookingsOnly('late')} disabled={settingsLoading}>
                تصفير عداد الباص المتأخر
              </button>
            </div>
          </div>

          <label className="field-label" htmlFor="current-week-key">
            <i className="fa-solid fa-calendar-check" aria-hidden="true" /> الأسبوع الحالي
          </label>
          <input id="current-week-key" className="field-input" type="text" value={currentWeekKey || 'غير متاح'} disabled />

          <div className="hero-actions admin-full-row">
            <button className="btn btn-primary" type="button" onClick={() => void handleDeleteCurrentWeekAttendance()} disabled={settingsLoading}>
              حذف سجل الأسبوع الحالي
            </button>
          </div>

          <label className="field-label" htmlFor="manual-week-key">
            <i className="fa-solid fa-keyboard" aria-hidden="true" /> حذف أسبوع يدوي
          </label>
          <input
            id="manual-week-key"
            className="field-input"
            type="text"
            placeholder="مثال: 2026-04-11_2026-04-17"
            value={manualWeekKey}
            onChange={(event) => setManualWeekKey(event.target.value)}
          />

          <div className="hero-actions admin-full-row">
            <button className="btn btn-secondary" type="button" onClick={() => void handleDeleteManualWeekAttendance()} disabled={settingsLoading}>
              حذف سجل الأسبوع المكتوب
            </button>
          </div>

          <label className="field-label" htmlFor="keep-weeks">
            <i className="fa-solid fa-filter" aria-hidden="true" /> تنظيف تلقائي (الافتراضي)
          </label>
          <select
            id="keep-weeks"
            className="field-input"
            value={keepLatestWeeks}
            onChange={(event) => setKeepLatestWeeks(event.target.value)}
          >
            <option value="0">بدون احتفاظ (حذف كل السجلات)</option>
          </select>

          <div className="hero-actions admin-full-row">
            <button className="btn btn-primary" type="button" onClick={() => void handleCleanupOldAttendance()} disabled={settingsLoading}>
              تنفيذ التنظيف التلقائي
            </button>
          </div>

          <div className="hero-actions admin-full-row">
            <button className="btn btn-logout" type="button" onClick={() => void handleDeleteAllAttendance()} disabled={settingsLoading}>
              حذف كل سجل الحضور
            </button>
          </div>

          <div className="admin-full-row">
            <p className="field-label"><i className="fa-solid fa-venus-mars" aria-hidden="true" /> الخطوط المختلطة (تتطلب اختيار شباب/بنات)</p>
            <div className="days-grid">
              {routeOptions.map((routeItem) => (
                <label className="day-pill" key={`settings-mixed-${routeItem.routeCode}`}>
                  <input
                    type="checkbox"
                    checked={weeklyForm.mixedRouteCodes.includes(routeItem.routeCode)}
                    onChange={() => toggleMixedRouteCode(routeItem.routeCode)}
                    disabled={settingsLoading}
                  />
                  <span>{routeItem.route} ({routeItem.routeCode})</span>
                </label>
              ))}
            </div>
            {routeOptions.length === 0 ? <p className="hint-text">لا توجد خطوط متاحة حاليًا.</p> : null}
            <div className="hero-actions" style={{ marginTop: '0.5rem' }}>
              <button className="btn btn-primary" type="button" onClick={() => void handleSaveMixedRoutesSettings()} disabled={settingsLoading}>
                حفظ الخطوط المختلطة
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <header className="admin-global-header" aria-label="ترويسة الأدمن">
        <div className="admin-global-brand">
          <img src="/assets/Img/red-logo.png" alt="AIU Bus" className="admin-global-logo" />
          <div>
            <h2>لوحة تحكم النقل</h2>
            <p>إدارة الحضور والحجوزات الأسبوعية</p>
          </div>
        </div>

        <div className="admin-global-actions">
          <button
            className="btn btn-secondary"
            type="button"
            onClick={() => {
              const loaded = handleLoadAdminDashboardCache();
              if (!loaded) {
                setSettingsError('لا توجد بيانات محفوظة محليًا للتحميل.');
              }
            }}
          >
            تحميل من التخزين
          </button>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => void handleManualRefreshCurrentPage()}
            disabled={isBackendDataRefreshing}
            title="يجلب أحدث نسخة من بيانات الباك اند المؤقتة لكل الصفحات"
          >
            {refreshButtonLabel}
          </button>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => void handleForceBackendRefresh()}
            disabled={isBackendDataRefreshing}
            title="الزر الوحيد الذي يطلب من السيرفر إعادة بناء البيانات من Firebase ثم جلبها"
          >
            BackEnd-API
          </button>
          <button className="btn btn-secondary" type="button" onClick={onBack}>واجهة الطالب</button>
          <button className="btn btn-logout" type="button" onClick={onLogout}>تسجيل خروج</button>
        </div>
      </header>

      <section className={`admin-shell ${isSidebarCollapsed ? 'admin-shell-sidebar-collapsed' : ''}`} aria-label="لوحة الأدمن">
      <aside className={`admin-sidebar ${isSidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="admin-sidebar-head">
          <h2>لوحة التحكم الرئيسية</h2>
          <button
            type="button"
            className="admin-sidebar-toggle"
            onClick={() => setIsSidebarCollapsed((previous) => !previous)}
            aria-label={isSidebarCollapsed ? 'إظهار القائمة الجانبية' : 'إخفاء القائمة الجانبية'}
            title={isSidebarCollapsed ? 'إظهار القائمة' : 'إخفاء القائمة'}
          >
            <i className={`fa-solid ${isSidebarCollapsed ? 'fa-angles-left' : 'fa-angles-right'}`} aria-hidden="true" />
          </button>
        </div>
        <nav className="admin-nav">
          {ADMIN_NAV_ITEMS.map((item) => (
            <button
              key={item.key}
              className={`admin-nav-item ${activePage === item.key ? 'active' : ''}`}
              type="button"
              onClick={() => setActivePage(item.key)}
            >
              <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
              <span className="admin-nav-item-label">{item.label}</span>
            </button>
          ))}
        </nav>
      </aside>

      <main className="admin-main">
        {MANUAL_REFRESH_ONLY ? (
          <p className="hint-text">آخر تحديث ({activePageLabel}): {activePageLastRefreshLabel}</p>
        ) : null}
        {activePage === 'attendance' ? renderAttendancePage() : null}
        {activePage === 'supervisor-attendance' ? renderSupervisorAttendancePage() : null}
        {activePage === 'early-bus' ? renderScheduleManagementPage('early') : null}
        {activePage === 'late-bus' ? renderScheduleManagementPage('late') : null}
        {activePage === 'bookings' ? renderBookingsPage() : null}
        {activePage === 'weekly' ? renderWeeklyPage() : null}
        {activePage === 'general-analytics' ? renderGeneralAnalyticsPage() : null}
        {activePage === 'settings' ? renderSettingsPage() : null}
      </main>

      {editModalOpen && editingSchedule ? (
        <div
          className="admin-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="تعديل الباص"
          onClick={(event) => handleModalOverlayClick(event, () => setEditModalOpen(false))}
        >
          <div className="admin-modal">
            <div className="admin-modal-head">
              <h3>تعديل الباص - {editingSchedule.busName}</h3>
              <button className="btn btn-secondary" type="button" onClick={() => setEditModalOpen(false)}>إغلاق</button>
            </div>

            {editError ? <p className="form-error">{editError}</p> : null}

            <div className="admin-form-grid">
              <label className="field-label">اسم الباص</label>
              <input className="field-input" type="text" value={editForm.busName} onChange={(event) => setEditForm((p) => ({ ...p, busName: event.target.value }))} />

              <label className="field-label">اسم الخط</label>
              <input className="field-input" type="text" value={editForm.routeName} onChange={(event) => setEditForm((p) => ({ ...p, routeName: event.target.value }))} />

              <label className="field-label">وقت التحرك</label>
              <input className="field-input" type="time" value={editForm.departureTime} onChange={(event) => setEditForm((p) => ({ ...p, departureTime: event.target.value }))} />

              <label className="field-label">وقت بداية الحجز</label>
              <input className="field-input" type="time" value={editForm.bookingStartTime} onChange={(event) => setEditForm((p) => ({ ...p, bookingStartTime: event.target.value }))} />

              <label className="field-label">وقت نهاية الحجز</label>
              <input className="field-input" type="time" value={editForm.bookingEndTime} onChange={(event) => setEditForm((p) => ({ ...p, bookingEndTime: event.target.value }))} />

              <label className="field-label">يوم بداية الحجز</label>
              <select className="field-input" value={String(editForm.bookingStartOffsetDays)} onChange={(event) => setEditForm((p) => ({ ...p, bookingStartOffsetDays: Number(event.target.value) }))}>
                <option value="-1">اليوم السابق</option>
                <option value="0">نفس اليوم</option>
              </select>

              <label className="field-label">يوم نهاية الحجز</label>
              <select className="field-input" value={String(editForm.bookingEndOffsetDays)} onChange={(event) => setEditForm((p) => ({ ...p, bookingEndOffsetDays: Number(event.target.value) }))}>
                <option value="-1">اليوم السابق</option>
                <option value="0">نفس اليوم</option>
              </select>

              <label className="field-label">بداية التفعيل</label>
              <input className="field-input" type="date" value={editForm.validFrom} onChange={(event) => setEditForm((p) => ({ ...p, validFrom: event.target.value }))} />

              <label className="field-label">نهاية التفعيل</label>
              <input className="field-input" type="date" value={editForm.validTo} onChange={(event) => setEditForm((p) => ({ ...p, validTo: event.target.value }))} />

              <div className="admin-full-row">
                <p className="field-label">أيام التشغيل</p>
                <div className="days-grid">
                  {WEEK_DAYS.map((dayName) => (
                    <label className="day-pill" key={`edit-${dayName}`}>
                      <input
                        type="checkbox"
                        checked={editForm.activeDays.includes(dayName)}
                        onChange={() => {
                          setEditForm((previous) => {
                            if (previous.activeDays.includes(dayName)) {
                              return {
                                ...previous,
                                activeDays: previous.activeDays.filter((item) => item !== dayName)
                              };
                            }

                            return {
                              ...previous,
                              activeDays: [...previous.activeDays, dayName]
                            };
                          });
                        }}
                      />
                      <span>{dayName}</span>
                    </label>
                  ))}
                </div>
              </div>

              <label className="field-label">السعة</label>
              <input className="field-input" type="number" min="1" value={editForm.capacity} onChange={(event) => setEditForm((p) => ({ ...p, capacity: event.target.value }))} />

              <div className="hero-actions admin-full-row">
                <button className="btn btn-primary" type="button" onClick={handleSaveEdit} disabled={editLoading}>
                  {editLoading ? 'جارٍ الحفظ...' : 'حفظ التعديل'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
      </section>
    </>
  );
}

export default AdminDashboardPage;
