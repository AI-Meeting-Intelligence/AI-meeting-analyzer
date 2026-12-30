const PDFDocument = require('pdfkit');
const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } = require('docx');
const { formatTimestamp } = require('../utils/helpers');

function generatePdfReport({ meeting, summary, transcript, actionItems = [], includeTranscript = false }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const buffers = [];

    doc.on('data', (chunk) => buffers.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(buffers)));
    doc.on('error', reject);

    // Header band
    doc.rect(0, 0, doc.page.width, 95).fill('#181332');
    doc.fillColor('#ffffff').fontSize(11).text('BRIEFLY · MEETING INTELLIGENCE REPORT', 50, 28, { characterSpacing: 1 });
    doc.fontSize(22).font('Helvetica-Bold').text(meeting.title || 'Untitled Meeting', 50, 46, { width: 495 });

    doc.y = 115;
    doc.fillColor('#334155').font('Helvetica').fontSize(10);
    doc.text(`Date: ${new Date(meeting.scheduledAt).toLocaleString()}`);
    doc.text(`Duration: ${formatTimestamp(meeting.durationSeconds || 0)}`);
    doc.text(`Organizer: ${meeting.organizer?.displayName || 'Unknown'} (${meeting.organizer?.email || ''})`);
    doc.text(`Status: ${meeting.status}`);
    if (meeting.participants?.length) {
      doc.text(
        `Participants: ${meeting.participants.map((p) => p.name || p.user?.displayName || p.email).filter(Boolean).join(', ')}`
      );
    }

    const sectionTitle = (text) => {
      doc.moveDown(1.1);
      doc.fillColor('#5741d9').font('Helvetica-Bold').fontSize(13).text(text);
      doc.moveTo(50, doc.y + 2).lineTo(545, doc.y + 2).strokeColor('#e6e8f0').stroke();
      doc.moveDown(0.5);
      doc.fillColor('#1e293b').font('Helvetica').fontSize(10.5);
    };

    if (summary) {
      sectionTitle('Executive Summary');
      doc.text(summary.shortSummary || summary.overview || 'No summary generated.', { lineGap: 3 });

      if (summary.detailedSummary) {
        sectionTitle('Detailed Summary');
        doc.text(summary.detailedSummary, { lineGap: 3 });
      }

      if (summary.keyPoints?.length) {
        sectionTitle('Key Discussion Points');
        summary.keyPoints.forEach((kp, idx) => {
          const ts = kp.timestampSeconds != null ? `[${formatTimestamp(kp.timestampSeconds)}] ` : '';
          doc.text(`${idx + 1}. ${ts}${kp.text}`, { lineGap: 2 });
        });
      }

      if (summary.decisions?.length) {
        sectionTitle('Decisions Made');
        summary.decisions.forEach((d, idx) => {
          const ts = d.timestampSeconds != null ? `[${formatTimestamp(d.timestampSeconds)}] ` : '';
          doc.font('Helvetica-Bold').text(`${idx + 1}. ${ts}${d.description}`, { lineGap: 2 });
          if (d.rationale) {
            doc.font('Helvetica').fillColor('#475569').text(`   Rationale: ${d.rationale}`, { lineGap: 2 });
            doc.fillColor('#1e293b');
          }
        });
      }

      sectionTitle('Meeting Sentiment & Topics');
      doc.text(`Overall Tone: ${summary.sentiment?.overallLabel || 'Neutral'} (Score: ${summary.sentiment?.overallScore ?? 0})`);
      if (summary.sentiment?.explanation) doc.text(summary.sentiment.explanation);
      if (summary.keywords?.length) {
        doc.moveDown(0.3).text(`Keywords: ${summary.keywords.join(', ')}`);
      }
      if (summary.categories?.length) {
        doc.text(`Categories: ${summary.categories.join(', ')}`);
      }
    }

    if (actionItems.length) {
      sectionTitle('Action Items');
      actionItems.forEach((item, idx) => {
        const owner = item.assigneeName || 'Unassigned';
        const due = item.dueDate ? new Date(item.dueDate).toLocaleDateString() : 'No deadline';
        doc.font('Helvetica-Bold').text(`${idx + 1}. ${item.title}`);
        doc.font('Helvetica').fillColor('#475569').text(
          `   Owner: ${owner} | Due: ${due} | Priority: ${item.priority} | Status: ${item.status}`
        );
        doc.fillColor('#1e293b');
      });
    }

    if (includeTranscript && transcript?.segments?.length) {
      doc.addPage();
      sectionTitle('Full Transcript');
      transcript.segments.forEach((seg) => {
        doc.font('Helvetica-Bold').fillColor('#5741d9').text(
          `[${formatTimestamp(seg.startSeconds)}] ${seg.speakerLabel}`,
          { continued: false }
        );
        doc.font('Helvetica').fillColor('#1e293b').text(seg.text, { lineGap: 2 });
        doc.moveDown(0.35);
      });
    }

    doc.end();
  });
}

async function generateDocxReport({ meeting, summary, transcript, actionItems = [], includeTranscript = false }) {
  const children = [
    new Paragraph({
      text: 'BRIEFLY · MEETING INTELLIGENCE REPORT',
      spacing: { after: 80 },
      children: [
        new TextRun({ text: 'BRIEFLY · MEETING INTELLIGENCE REPORT', bold: true, color: '5741D9', size: 18 }),
      ],
    }),
    new Paragraph({
      text: meeting.title || 'Untitled Meeting',
      heading: HeadingLevel.TITLE,
      spacing: { after: 200 },
    }),
    new Paragraph({
      children: [
        new TextRun({ text: 'Date: ', bold: true }),
        new TextRun(new Date(meeting.scheduledAt).toLocaleString()),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({ text: 'Duration: ', bold: true }),
        new TextRun(formatTimestamp(meeting.durationSeconds || 0)),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({ text: 'Organizer: ', bold: true }),
        new TextRun(`${meeting.organizer?.displayName || 'Unknown'} (${meeting.organizer?.email || ''})`),
      ],
      spacing: { after: 200 },
    }),
  ];

  const addHeading = (text) => {
    children.push(
      new Paragraph({
        text,
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 240, after: 120 },
      })
    );
  };

  if (summary) {
    addHeading('Executive Summary');
    children.push(new Paragraph({ text: summary.shortSummary || summary.overview || 'No summary generated.' }));

    if (summary.detailedSummary) {
      addHeading('Detailed Summary');
      summary.detailedSummary.split('\n').filter(Boolean).forEach((para) => {
        children.push(new Paragraph({ text: para, spacing: { after: 100 } }));
      });
    }

    if (summary.keyPoints?.length) {
      addHeading('Key Discussion Points');
      summary.keyPoints.forEach((kp, i) => {
        const ts = kp.timestampSeconds != null ? `[${formatTimestamp(kp.timestampSeconds)}] ` : '';
        children.push(new Paragraph({ text: `${i + 1}. ${ts}${kp.text}`, spacing: { after: 60 } }));
      });
    }

    if (summary.decisions?.length) {
      addHeading('Decisions Made');
      summary.decisions.forEach((d, i) => {
        const ts = d.timestampSeconds != null ? `[${formatTimestamp(d.timestampSeconds)}] ` : '';
        children.push(
          new Paragraph({
            children: [
              new TextRun({ text: `${i + 1}. ${ts}${d.description}`, bold: true }),
              ...(d.rationale ? [new TextRun({ text: ` — ${d.rationale}`, italics: true })] : []),
            ],
            spacing: { after: 80 },
          })
        );
      });
    }

    addHeading('Sentiment & Keywords');
    children.push(new Paragraph({ text: `Overall Tone: ${summary.sentiment?.overallLabel || 'Neutral'}` }));
    if (summary.keywords?.length) {
      children.push(new Paragraph({ text: `Keywords: ${summary.keywords.join(', ')}` }));
    }
  }

  if (actionItems.length) {
    addHeading('Action Items');
    actionItems.forEach((item, i) => {
      const owner = item.assigneeName || 'Unassigned';
      const due = item.dueDate ? new Date(item.dueDate).toLocaleDateString() : 'No deadline';
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: `${i + 1}. ${item.title}`, bold: true }),
            new TextRun({ text: ` | Owner: ${owner} | Due: ${due} | Priority: ${item.priority} | Status: ${item.status}` }),
          ],
          spacing: { after: 80 },
        })
      );
    });
  }

  if (includeTranscript && transcript?.segments?.length) {
    addHeading('Full Transcript');
    transcript.segments.forEach((seg) => {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: `[${formatTimestamp(seg.startSeconds)}] ${seg.speakerLabel}: `, bold: true, color: '5741D9' }),
            new TextRun(seg.text),
          ],
          spacing: { after: 80 },
        })
      );
    });
  }

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 400 },
      children: [new TextRun({ text: 'Generated by Briefly AI Meeting Analyzer', size: 16, color: '64748B' })],
    })
  );

  const doc = new Document({
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}

module.exports = { generatePdfReport, generateDocxReport };
