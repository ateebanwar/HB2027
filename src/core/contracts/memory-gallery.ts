export type MemoryWallIndex = 1 | 2 | 3;

export interface MemoryPhotoFrameEntry {
  readonly id: string;
  readonly wallIndex: MemoryWallIndex;
  readonly slotIndex: number;
  readonly imageUrl: string;
  readonly isFuturePlaceholder?: boolean;
  readonly dateUrdu: string;
  readonly titleUrdu: string;
  readonly storyUrdu: string;
  readonly shayariUrdu: string;
}

export interface MemoryGalleryWallSpec {
  readonly wallIndex: MemoryWallIndex;
  readonly wallTitleUrdu: string;
  readonly frames: readonly MemoryPhotoFrameEntry[];
}

export interface MemoryVideoSlideEntry {
  readonly id: string;
  readonly videoUrl: string;
  readonly posterUrl: string;
  readonly dateUrdu: string;
  readonly titleUrdu: string;
  readonly storyUrdu: string;
  readonly shayariUrdu: string;
}

export interface MemoryGalleryManifest {
  readonly roomTitleUrdu: string;
  readonly walls: readonly MemoryGalleryWallSpec[];
  readonly videoSlides: readonly MemoryVideoSlideEntry[];
}

export const DEFAULT_MEMORY_GALLERY_MANIFEST: MemoryGalleryManifest = {
  roomTitleUrdu: 'یادوں کی گیلری',
  walls: [
    {
      wallIndex: 1,
      wallTitleUrdu: 'شروعات',
      frames: [
        {
          id: 'mem-01',
          wallIndex: 1,
          slotIndex: 0,
          imageUrl: '/images/memory/memory-01.jpg',
          dateUrdu: '۲۳ جنوری ۲۰۰۶',
          titleUrdu: 'پہلا نور — ستاروں کی رات',
          storyUrdu:
            'جس رات آسمان نے آپ کی مسکراہٹ کا استقبال کیا، اسی پل کائنات میں ایک نئی کہانی کا آغاز ہوا۔ وقت گزرنے کے ساتھ ہر لمحہ مزید قیمتی ہوتا گیا۔',
          shayariUrdu:
            'آغازِ سفر خوب تھا، منزل بھی حسیں ہے\nہر یاد تیرے نام سے روشن ہے یہیں ہے',
        },
        {
          id: 'mem-02',
          wallIndex: 1,
          slotIndex: 1,
          imageUrl: '/images/memory/memory-02.jpg',
          dateUrdu: '۱۲ مارچ ۲۰۲۴',
          titleUrdu: 'پہلی ملاقات کا سنہری لمحہ',
          storyUrdu:
            'خاموش فضا میں ہلکی سی مسکراہٹ اور نظر کی پہلی شناسائی نے دل کے آنگن میں ایسے چراغ جلائے جو آج بھی پوری تابندگی سے چمکتے ہیں۔',
          shayariUrdu:
            'وہ پہلی نظر کا فسانہ عجب تھا\nخاموشی میں دل کا ترانہ عجب تھا',
        },
        {
          id: 'mem-03',
          wallIndex: 1,
          slotIndex: 2,
          imageUrl: '/images/memory/memory-03.jpg',
          dateUrdu: '۱۸ اپریل ۲۰۲۴',
          titleUrdu: 'گلاب اور بارش کی شام',
          storyUrdu:
            'سُرخ گلابوں کی خوشبو اور دھیمی بارش کی بوندوں کے درمیان کی گئی وہ طویل گفتگو آج بھی دل کے نہاں خانے میں تازہ ہے۔',
          shayariUrdu:
            'بوندوں نے گنگنائی تیری بات دیر تک\nمہکی رہی چمن میں وہ سوغات دیر تک',
        },
        {
          id: 'mem-04',
          wallIndex: 1,
          slotIndex: 3,
          imageUrl: '/images/memory/memory-04.jpg',
          dateUrdu: '۵ جون ۲۰۲۴',
          titleUrdu: 'چاندنی کا خاموش وعدہ',
          storyUrdu:
            'ٹھنڈی ہواؤں اور چاندنی کے سائے تلے یہ عہد باندھا گیا کہ چاہے حالات کچھ بھی ہوں، یہ ساتھ اور احترام ہمیشہ قائم رہے گا۔',
          shayariUrdu:
            'چاندنی گواہ ہے ہمارے اس عہدِ وفا کی\nہر سانس میں شامل ہے خوشبو تیری دعا کی',
        },
      ],
    },
    {
      wallIndex: 2,
      wallTitleUrdu: 'خاص لمحے',
      frames: [
        {
          id: 'mem-05',
          wallIndex: 2,
          slotIndex: 0,
          imageUrl: '/images/memory/memory-05.jpg',
          dateUrdu: '۱۴ اگست ۲۰۲۴',
          titleUrdu: 'سُرخ چنار کی راہگزر',
          storyUrdu:
            'خزاں کے سنہری اور عنابی پتوں کے نیچے چلتے ہوئے وقت جیسے تھم سا گیا تھا۔ ہر قدم پر ہنسی اور سکون کا ایک نیا رنگ بکھرا تھا۔',
          shayariUrdu:
            'چناروں کے سائے میں چلتے رہے ہم\nمحبت کے دیپوں سے جلتے رہے ہم',
        },
        {
          id: 'mem-06',
          wallIndex: 2,
          slotIndex: 1,
          imageUrl: '/images/memory/memory-06.jpg',
          dateUrdu: '۲۹ ستمبر ۲۰۲۴',
          titleUrdu: 'قہوہ اور دل کی باتیں',
          storyUrdu:
            'شام کے ڈھلتے سائے اور گرم قہوے کے ساتھ بننے والی یادیں ثابت کرتی ہیں کہ اصل خوشی سب سے سادہ لمحوں میں چھپی ہوتی ہے۔',
          shayariUrdu:
            'شامِ سُخن میں تیری ہنسی کا کمال تھا\nہر لفظ دل کے واسطے روشن مثال تھا',
        },
        {
          id: 'mem-07',
          wallIndex: 2,
          slotIndex: 2,
          imageUrl: '/images/memory/memory-07.jpg',
          dateUrdu: '۱۱ نومبر ۲۰۲۴',
          titleUrdu: 'فانوسوں کی گلی میں سفر',
          storyUrdu:
            'ہزاروں سنہری فانوسوں کی روشنی میں جگمگاتے چہرے اور بے ساختہ قہقہے، اس شام نے ہماری داستان میں ایک شاہی باب کا اضافہ کیا۔',
          shayariUrdu:
            'جگمگاتے تھے فانوس تیری دید سے پہلے\nنور برسا جو تو آئی میری عید سے پہلے',
        },
        {
          id: 'mem-08',
          wallIndex: 2,
          slotIndex: 3,
          imageUrl: '/images/memory/memory-08.jpg',
          dateUrdu: '۲۴ دسمبر ۲۰۲۴',
          titleUrdu: 'سرد رات کا گرم احساس',
          storyUrdu:
            'سرد ہواؤں کی پروا کیے بغیر دلوں میں بسی گرماہٹ اور خلوص نے ہر مشکل کو آسان اور ہر لمحے کو یادگار بنا دیا۔',
          shayariUrdu:
            'سرد موسم بھی تیری قربت سے مہک اٹھا\nدل کا ہر کونہ تیرے نام سے چمک اٹھا',
        },
      ],
    },
    {
      wallIndex: 3,
      wallTitleUrdu: 'آنے والا کل',
      frames: [
        {
          id: 'mem-09',
          wallIndex: 3,
          slotIndex: 0,
          imageUrl: '/images/memory/memory-09.jpg',
          dateUrdu: '۱۰ فروری ۲۰۲۵',
          titleUrdu: 'سحر کی پہلی کرن',
          storyUrdu:
            'نئی صبح کی سنہری روشنی میں دیکھے گئے خواب، جہاں ہر آنے والا دن پچھلے دن سے زیادہ خوبصورت اور پُرسکون نظر آتا ہے۔',
          shayariUrdu:
            'صبحِ نو لے کے آئی ہے پیغامِ مسرت\nساتھ تیرا رہے تو ہر پل ہے جنت',
        },
        {
          id: 'mem-10',
          wallIndex: 3,
          slotIndex: 1,
          imageUrl: '/images/memory/memory-10.jpg',
          dateUrdu: '۱۹ مئی ۲۰۲۵',
          titleUrdu: 'خوابوں کا قصرِ کائنات',
          storyUrdu:
            'یہ پورا محل اسی محبت اور عقیدت کی علامت ہے—جہاں ہر دیوار پر عزت، وفا اور حسین یادوں کے نقوش سجائے گئے ہیں۔',
          shayariUrdu:
            'دل کے ایوان میں تیری ہی تصویر سجی ہے\nہر تمنا میری بس تجھ سے ہی جڑی ہے',
        },
        {
          id: 'mem-11',
          wallIndex: 3,
          slotIndex: 2,
          imageUrl: '/images/memory/memory-11.jpg',
          dateUrdu: '۱۲ دسمبر ۲۰۲۵',
          titleUrdu: 'دعاؤں بھرا جشنِ سالگرہ',
          storyUrdu:
            'آپ کی مسکراہٹ، وقار اور نرم دلی کے لیے بے شمار دعائیں۔ اللہ کرے آپ کا ہر سال خوشیوں اور کامیابیوں سے لبریز رہے۔',
          shayariUrdu:
            'سالگرہ کی یہ شب نور برساتے رہے\nتیری ہنسی کے پھول یونہی مسکراتے رہے',
        },
        {
          id: 'mem-12',
          wallIndex: 3,
          slotIndex: 3,
          imageUrl: '/images/memory/memory-12.jpg',
          isFuturePlaceholder: true,
          dateUrdu: 'آنے والا کل',
          titleUrdu: 'ہماری اگلی تصویر یہاں لگے گی...',
          storyUrdu:
            'ابھی سفر جاری ہے اور بہت سی انمول یادیں ابھی بننی باقی ہیں۔ یہ سنہری فریم ہمارے آنے والے کل کی سب سے خوبصورت تصویر کا منتظر ہے۔',
          shayariUrdu:
            'کہانی ختم نہیں، یہ تو آغازِ بیاں ہے\nابھی باقی کئی منزلیں، ابھی سارا جہاں ہے',
        },
      ],
    },
  ],
  videoSlides: [
    {
      id: 'vid-01',
      videoUrl: '/videos/memory/memory-video-01.mp4',
      posterUrl: '/images/memory/memory-05.jpg',
      dateUrdu: 'چلتی یادیں — بابِ اول',
      titleUrdu: 'سنہری لمحوں کی جھلک',
      storyUrdu:
        'تصویروں سے آگے بڑھ کر یہ چلتا ہوا منظر ان قہقہوں، روشنیوں اور نرم احساسات کو سمیٹتا ہے جو وقت کی قید سے آزاد ہیں۔',
      shayariUrdu:
        'وقت کے صفحے پہ چلتے ہوئے منظر کی طرح\nتم بسی ہو میرے دل میں کسی گوہر کی طرح',
    },
    {
      id: 'vid-02',
      videoUrl: '/videos/memory/memory-video-02.mp4',
      posterUrl: '/images/memory/memory-08.jpg',
      dateUrdu: 'چلتی یادیں — بابِ دوم',
      titleUrdu: 'محبتوں اور دعاؤں کا سفر',
      storyUrdu:
        'ہر فریم میں چھپی کہانی ہمیں یاد دلاتی ہے کہ سچی دوستی اور محبت زندگی کو ایک خوبصورت محل بنا دیتی ہے۔',
      shayariUrdu:
        'سفرِ شوق میں ہر گام اجالا تیرا\nمیری ہر صبح کا عنوان حوالہ تیرا',
    },
    {
      id: 'vid-03',
      videoUrl: '/videos/memory/memory-video-03.mp4',
      posterUrl: '/images/memory/memory-11.jpg',
      dateUrdu: 'چلتی یادیں — بابِ سوم',
      titleUrdu: 'رُخسار کے لیے لازوال تحفہ',
      storyUrdu:
        'آنے والے تمام برس آپ کے لیے صحت، مسرت اور دل کے سکون کی نئی بہاریں لے کر آئیں—سالگرہ مبارک ہو۔',
      shayariUrdu:
        'ہزاروں سال روشن ہو تمہاری بزمِ حیات\nخوشی سے گونجتی رہے تمہاری ہر اک بات',
    },
  ],
};

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : fallback;
}

export function flattenMemoryFrames(
  manifest: MemoryGalleryManifest
): readonly MemoryPhotoFrameEntry[] {
  const list: MemoryPhotoFrameEntry[] = [];
  for (const wall of manifest.walls) {
    for (const frame of wall.frames) {
      list.push(frame);
    }
  }
  return list;
}

/**
 * Validates and normalizes user-edited `/data/memory-gallery.json` safely,
 * falling back cleanly to `DEFAULT_MEMORY_GALLERY_MANIFEST` for any missing fields.
 */
export function normalizeMemoryGalleryManifest(raw: unknown): MemoryGalleryManifest {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_MEMORY_GALLERY_MANIFEST;
  }
  const obj = raw as Record<string, unknown>;
  const rawWalls = Array.isArray(obj.walls) ? obj.walls : [];
  const rawVideos = Array.isArray(obj.videoSlides) ? obj.videoSlides : [];

  const walls: MemoryGalleryWallSpec[] = DEFAULT_MEMORY_GALLERY_MANIFEST.walls.map(
    (defWall, wIdx) => {
      const candidateWall = rawWalls[wIdx] as Record<string, unknown> | undefined;
      const candFrames = Array.isArray(candidateWall?.frames) ? candidateWall.frames : [];
      const frames: MemoryPhotoFrameEntry[] = defWall.frames.map((defFrame, fIdx) => {
        const cf = candFrames[fIdx] as Record<string, unknown> | undefined;
        if (!cf) return defFrame;
        return {
          id: asString(cf.id, defFrame.id),
          wallIndex: defWall.wallIndex,
          slotIndex: typeof cf.slotIndex === 'number' ? cf.slotIndex : defFrame.slotIndex,
          imageUrl: asString(cf.imageUrl, defFrame.imageUrl),
          isFuturePlaceholder:
            typeof cf.isFuturePlaceholder === 'boolean'
              ? cf.isFuturePlaceholder
              : defFrame.isFuturePlaceholder,
          dateUrdu: asString(cf.dateUrdu, defFrame.dateUrdu),
          titleUrdu: asString(cf.titleUrdu, defFrame.titleUrdu),
          storyUrdu: asString(cf.storyUrdu, defFrame.storyUrdu),
          shayariUrdu: asString(cf.shayariUrdu, defFrame.shayariUrdu),
        };
      });

      return {
        wallIndex: defWall.wallIndex,
        wallTitleUrdu: asString(candidateWall?.wallTitleUrdu, defWall.wallTitleUrdu),
        frames,
      };
    }
  );

  const videoSlides: readonly MemoryVideoSlideEntry[] =
    rawVideos.length > 0
      ? rawVideos.map((entry, idx) => {
          const defSlide =
            DEFAULT_MEMORY_GALLERY_MANIFEST.videoSlides[
              idx % DEFAULT_MEMORY_GALLERY_MANIFEST.videoSlides.length
            ]!;
          const cv = (entry ?? {}) as Record<string, unknown>;
          return {
            id: asString(cv.id, `vid-0${idx + 1}`),
            videoUrl: asString(cv.videoUrl, defSlide.videoUrl),
            posterUrl: asString(cv.posterUrl, defSlide.posterUrl),
            dateUrdu: asString(cv.dateUrdu, defSlide.dateUrdu),
            titleUrdu: asString(cv.titleUrdu, defSlide.titleUrdu),
            storyUrdu: asString(cv.storyUrdu, defSlide.storyUrdu),
            shayariUrdu: asString(cv.shayariUrdu, defSlide.shayariUrdu),
          };
        })
      : DEFAULT_MEMORY_GALLERY_MANIFEST.videoSlides;

  return {
    roomTitleUrdu: asString(obj.roomTitleUrdu, DEFAULT_MEMORY_GALLERY_MANIFEST.roomTitleUrdu),
    walls,
    videoSlides,
  };
}
