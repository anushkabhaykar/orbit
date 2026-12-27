import { jsPDF } from 'jspdf';
import { formatDate, slugify, stripMarkdown } from './formatters.js';

/**
 * Generates a crisp, multi-page editorial PDF brief using jsPDF.
 */
export function exportBriefToPdf(brief) {
  if (!brief) throw new Error('No active brief to export.');

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const maxWidth = pageWidth - margin * 2;
  let y = 50;

  const ensureSpace = (needed = 40) => {
    if (y + needed > pageHeight - 48) {
      doc.addPage();
      y = 48;
    }
  };

  // Header brand bar
  doc.setFillColor(17, 19, 24);
  doc.rect(0, 0, pageWidth, 86, 'F');

  doc.setTextColor(85, 128, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('ORBIT  ·  ZERO-ASSUMPTION BRIEF CLARITY ENGINE', margin, 30);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  const titleLines = doc.splitTextToSize(brief.title || 'Project Brief', maxWidth - 90);
  doc.text(titleLines[0], margin, 56);

  // Clarity badge on right
  doc.setFillColor(37, 88, 255);
  doc.roundedRect(pageWidth - margin - 78, 34, 78, 32, 6, 6, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8);
  doc.text('CLARITY', pageWidth - margin - 39, 46, { align: 'center' });
  doc.setFontSize(13);
  doc.text(`${brief.clarityScore ?? 0}%`, pageWidth - margin - 39, 60, { align: 'center' });

  y = 108;

  // Metadata strip
  doc.setTextColor(95, 102, 118);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Channel: ${brief.channel || '—'}   |   Updated: ${formatDate(brief.updatedAt)}   |   Engine: ${(brief.engineMode || 'rule-based').toUpperCase()}`,
    margin,
    y
  );
  y += 18;
  doc.setDrawColor(226, 224, 216);
  doc.line(margin, y, pageWidth - margin, y);
  y += 22;

  const drawHeading = (label) => {
    ensureSpace(36);
    doc.setTextColor(37, 88, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(label.toUpperCase(), margin, y);
    y += 14;
    doc.setTextColor(17, 19, 24);
  };

  const drawBody = (text, size = 10, color = [42, 47, 58]) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(String(text || ''), maxWidth);
    lines.forEach((line) => {
      ensureSpace(16);
      doc.text(line, margin, y);
      y += size * 1.42;
    });
    y += 8;
  };

  // Executive Summary
  drawHeading('Executive Summary');
  drawBody(brief.summary || 'No summary provided.');

  // Structured Brief Sections
  if ((brief.briefSections || []).length) {
    brief.briefSections.forEach((sec) => {
      ensureSpace(44);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(17, 19, 24);
      doc.text(sec.title, margin, y);
      y += 14;
      drawBody(stripMarkdown(sec.content), 9.5);
    });
  }

  // 10 Dimensions Table
  if ((brief.dimensions || []).length) {
    y += 6;
    drawHeading('10-Dimension Evidence Matrix');
    brief.dimensions.forEach((dim) => {
      ensureSpace(34);
      const statusText =
        dim.status === 'confirmed'
          ? 'CONFIRMED'
          : dim.status === 'unclear'
          ? 'UNCLEAR'
          : 'MISSING';
      const statusColor =
        dim.status === 'confirmed'
          ? [5, 150, 105]
          : dim.status === 'unclear'
          ? [217, 119, 6]
          : [225, 29, 72];

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(17, 19, 24);
      doc.text(dim.name, margin, y);

      doc.setTextColor(...statusColor);
      doc.setFontSize(8);
      doc.text(`${statusText} (${dim.confidence ?? 0}%)`, pageWidth - margin, y, {
        align: 'right',
      });
      y += 12;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(74, 79, 92);
      const valLines = doc.splitTextToSize(dim.extractedValue || 'To Be Confirmed', maxWidth);
      valLines.forEach((l) => {
        ensureSpace(14);
        doc.text(l, margin, y);
        y += 12;
      });
      y += 5;
    });
  }

  // Deliverables
  if ((brief.deliverables || []).length) {
    y += 6;
    drawHeading('Deliverables Checklist');
    brief.deliverables.forEach((d) => {
      ensureSpace(20);
      const box = d.done ? '[✓]' : '[ ]';
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(d.done ? 5 : 17, d.done ? 120 : 19, d.done ? 80 : 24);
      const lines = doc.splitTextToSize(
        `${box}  ${d.title}  (${d.category} · ${d.owner})`,
        maxWidth
      );
      lines.forEach((l) => {
        doc.text(l, margin, y);
        y += 13;
      });
      y += 2;
    });
    y += 8;
  }

  // Open & Resolved Questions
  if ((brief.questions || []).length) {
    drawHeading('Client Clarification Questions');
    brief.questions.forEach((q, idx) => {
      ensureSpace(34);
      const pTag = q.priority === 'high' ? 'P0' : q.priority === 'medium' ? 'P1' : 'P2';
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(17, 19, 24);
      const qLines = doc.splitTextToSize(`${idx + 1}. [${pTag}] ${q.text}`, maxWidth);
      qLines.forEach((l) => {
        ensureSpace(14);
        doc.text(l, margin, y);
        y += 13;
      });
      if (q.answer) {
        doc.setFont('helvetica', 'italic');
        doc.setTextColor(5, 120, 80);
        const aLines = doc.splitTextToSize(`Answer: ${q.answer}`, maxWidth - 12);
        aLines.forEach((l) => {
          ensureSpace(14);
          doc.text(l, margin + 12, y);
          y += 12;
        });
      }
      y += 6;
    });
  }

  // Footer page numbers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(140, 145, 158);
    doc.text(
      `ORBIT Brief Clarity Engine  ·  Page ${p} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 22,
      { align: 'center' }
    );
  }

  const filename = `${slugify(brief.title)}-orbit-brief.pdf`;
  doc.save(filename);
  return filename;
}

/**
 * Generates a finalized Statement of Work (SOW) PDF containing original request,
 * approved scope, deliverables, exclusions, assumptions, resolved clarifications,
 * limitations, and workflow approval metadata.
 */
export function exportSowPdf(brief, { approval = null, latestVersion = null } = {}) {
  if (!brief) throw new Error('No active brief to export as Statement of Work.');

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const maxWidth = pageWidth - margin * 2;
  let y = 50;

  const ensureSpace = (needed = 42) => {
    if (y + needed > pageHeight - 48) {
      doc.addPage();
      y = 48;
    }
  };

  doc.setFillColor(17, 19, 24);
  doc.rect(0, 0, pageWidth, 92, 'F');

  doc.setTextColor(85, 128, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('ORBIT  ·  STATEMENT OF WORK (SOW)', margin, 28);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  const titleLines = doc.splitTextToSize(brief.title || 'Project Statement of Work', maxWidth - 105);
  doc.text(titleLines[0], margin, 54);

  const verNum = approval?.versionNumber || latestVersion?.versionNumber || 1;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(190, 200, 220);
  doc.text(
    `Client: ${approval?.clientName || 'To Be Confirmed'}   |   Version: v${verNum}`,
    margin,
    76
  );

  doc.setFillColor(5, 150, 105);
  doc.roundedRect(pageWidth - margin - 88, 32, 88, 34, 6, 6, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('READINESS', pageWidth - margin - 44, 45, { align: 'center' });
  doc.setFontSize(13);
  doc.text(`${brief.clarityScore ?? 0}%`, pageWidth - margin - 44, 60, { align: 'center' });

  y = 114;

  const drawHeading = (label) => {
    ensureSpace(34);
    doc.setTextColor(37, 88, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(label.toUpperCase(), margin, y);
    y += 14;
    doc.setTextColor(17, 19, 24);
  };

  const drawBody = (text, size = 9.5, color = [42, 47, 58]) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(String(text || ''), maxWidth);
    lines.forEach((line) => {
      ensureSpace(15);
      doc.text(line, margin, y);
      y += size * 1.42;
    });
    y += 6;
  };

  drawHeading('1. Original Client Request (Immutable Baseline)');
  drawBody(brief.rawText || 'Original request not recorded.');

  drawHeading('2. Approved Scope Summary & Specifications');
  drawBody(brief.summary || 'No summary provided.');
  (brief.briefSections || []).forEach((sec) => {
    ensureSpace(34);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(17, 19, 24);
    doc.text(sec.title, margin, y);
    y += 13;
    drawBody(stripMarkdown(sec.content), 9.2);
  });

  drawHeading('3. Confirmed Scope Dimensions');
  const confirmed = (brief.dimensions || []).filter((d) => d.status === 'confirmed');
  const unresolved = (brief.dimensions || []).filter((d) => d.status !== 'confirmed');
  if (confirmed.length === 0) {
    drawBody('No dimensions confirmed yet.');
  } else {
    confirmed.forEach((d) => {
      ensureSpace(22);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(`• ${d.name}:`, margin, y);
      doc.setFont('helvetica', 'normal');
      const vLines = doc.splitTextToSize(d.extractedValue || 'Confirmed', maxWidth - 130);
      vLines.forEach((vl, i) => {
        doc.text(vl, margin + 125, y);
        if (i < vLines.length - 1) y += 13;
      });
      y += 16;
    });
  }

  drawHeading('4. Deliverables');
  const deliverables = brief.deliverables || [];
  if (deliverables.length === 0) {
    drawBody('No deliverables defined.');
  } else {
    deliverables.forEach((d, idx) => {
      drawBody(`${idx + 1}. ${d.title} (${d.category} · Owner: ${d.owner})`, 9.2);
    });
  }

  drawHeading('5. Resolved Clarification Questions');
  const resolvedQ = (brief.questions || []).filter((q) => q.status === 'resolved' && q.answer);
  if (resolvedQ.length === 0) {
    drawBody('No clarification questions resolved yet.');
  } else {
    resolvedQ.forEach((q, idx) => {
      drawBody(`${idx + 1}. [${q.dimension || 'General'}] Q: ${q.text}\n    Client Answer: ${q.answer}`, 9.2);
    });
  }

  drawHeading('6. Exclusions, Assumptions & Remaining Limitations');
  drawBody(`Exclusions: ${approval?.exclusions || 'Standard out-of-scope items (third-party licenses, ongoing paid hosting fees, unapproved scope changes) are excluded unless specified.'}`);
  drawBody(`Assumptions: ${approval?.assumptions || 'Client will supply timely feedback and required content/assets according to agreed milestones.'}`);
  if (unresolved.length > 0) {
    drawBody(
      `Remaining Unresolved / Open Items (${unresolved.length}): ${unresolved
        .map((d) => `${d.name} (${d.status.toUpperCase()})`)
        .join(', ')}`,
      9.2,
      [180, 83, 9]
    );
  } else {
    drawBody('Remaining Limitations: None — all 10 scope dimensions are confirmed.', 9.2, [5, 120, 80]);
  }

  drawHeading('7. Workflow Approval Record & Party Sign-Off');
  const generatedAt = new Date().toISOString();
  const effectiveStatus =
    brief.sowStatus === 'approved' || approval?.status === 'approved'
      ? 'WORKFLOW APPROVED (Non-Cryptographic Record)'
      : brief.sowStatus === 'rejected' || approval?.status === 'rejected'
      ? 'REVISION REQUESTED / REJECTED'
      : brief.sowStatus === 'awaiting_approval'
      ? 'AWAITING APPROVAL'
      : 'DRAFT FOR APPROVAL';
  drawBody(
    `Approval Status: ${effectiveStatus}\n` +
      `Approved By: ${approval ? `${approval.approverName} (${approval.approverRole})` : 'Pending Approval'}\n` +
      `Client Representative: ${approval?.clientName || 'To Be Confirmed'}\n` +
      `Version Approved: v${verNum}   |   Approval Date: ${approval?.approvedAt ? formatDate(approval.approvedAt) : 'Pending'}\n` +
      `Generated Timestamp: ${generatedAt}`,
    9.2
  );
  if (approval?.approvalNotes) {
    drawBody(`Notes: ${approval.approvalNotes}`, 9.2);
  }

  ensureSpace(78);
  y += 8;
  doc.setDrawColor(190, 195, 208);
  doc.line(margin, y + 26, margin + 210, y + 26);
  doc.line(pageWidth - margin - 210, y + 26, pageWidth - margin, y + 26);
  doc.setFontSize(8.5);
  doc.setTextColor(95, 102, 118);
  doc.text('Authorized Agency / PM Sign-Off & Date', margin, y + 40);
  doc.text('Authorized Client Sign-Off & Date', pageWidth - margin - 210, y + 40);

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(140, 145, 158);
    doc.text(
      `ORBIT Statement of Work  ·  v${verNum}  ·  Page ${p} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 22,
      { align: 'center' }
    );
  }

  const filename = `${slugify(brief.title)}-orbit-sow-v${verNum}.pdf`;
  doc.save(filename);
  return filename;
}

/**
 * Triggers crisp browser print dialog for Print-to-PDF from any tab.
 */
export function triggerPrintView() {
  window.print();
}
