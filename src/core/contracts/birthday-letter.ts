export interface BirthdayLetterContent {
  readonly balloonTopText: string;
  readonly balloonHeroUrduName: string;
  readonly letterTitleUrdu: string;
  readonly letterBodyLinesUrdu: readonly string[];
  readonly letterClosingUrdu: string;
  readonly closeButtonLabelUrdu: string;
}

/**
 * Typed Urdu Birthday Letter & Hero Balloon copy.
 * Note: Placeholder Urdu text — replace with final custom message later.
 */
export const BIRTHDAY_LETTER_CONTENT: BirthdayLetterContent = {
  balloonTopText: 'Happy Birthday',
  balloonHeroUrduName: 'رُخسار',
  letterTitleUrdu: 'سالگرہ مبارک ہو، رُخسار',
  letterBodyLinesUrdu: [
    'آج کے اس حسین دن پر دل کی گہرائیوں سے سالگرہ کی ڈھیروں مبارکباد۔',
    'خدا کرے آپ کی زندگی ہمیشہ خوشیوں، مسکراہٹوں اور روشنیوں سے بھری رہے۔',
  ],
  letterClosingUrdu: 'نیک تمناؤں کے ساتھ',
  closeButtonLabelUrdu: 'خَط بند کریں',
};
