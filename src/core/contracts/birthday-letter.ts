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
    'آج کے اس خوبصورت اور نورانی دن پر دل کی گہرائیوں سے سالگرہ کی ڈھیروں مبارکباد۔',
    'دعا ہے کہ آپ کی زندگی کا ہر لمحہ مسکراہٹوں، سکون اور محبت کے رنگوں سے سجا رہے۔',
    'آپ کے قدموں تلے خوشیوں کے پھول کھلیں اور ہر خواب حقیقت بن کر آپ کے آنگن میں اُترے۔',
    'خدا آپ کو ہمیشہ سلامت، خوشحال اور کامیابیوں کے روشن آسمان تلے آباد رکھے۔',
  ],
  letterClosingUrdu: 'خلوص و دعاؤں کے ساتھ',
  closeButtonLabelUrdu: 'خَط بند کریں',
};
