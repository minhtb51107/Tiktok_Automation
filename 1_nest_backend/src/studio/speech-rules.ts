/**
 * Vietnamese social-text speech rules (data only). Independently authored for this
 * project: no external dictionary or corpus is copied.
 *
 * Priorities inside the engine: user overrides > phrases > numbers > context rules >
 * safe dictionary. Context rules never fire without evidence; otherwise the token is
 * kept verbatim and recorded as an ambiguous term.
 */
export const SPEECH_DICTIONARY_VERSION = 'vi-social-speech/3.5';
export const SPEECH_POLICY_VERSION = 'vi-speech-policy/3.1';
export const SPEECH_NORMALIZER_VERSION = 'vi-speech-norm/3';

export interface RuleToken {
  start: number;
  end: number;
  text: string;
  lower: string;
}
export interface RuleContext {
  token: RuleToken;
  text: string;
  prev: RuleToken | undefined;
  next: RuleToken | undefined;
  /** Previous / next word if no sentence/clause punctuation separates it. */
  prevSameClause: RuleToken | undefined;
  nextSameClause: RuleToken | undefined;
  sentenceStart: boolean;
  clauseStart: boolean;
  clauseEnd: boolean;
  endsWithQuestion: boolean;
  /** Lower-cased words of the sentence/clause containing the token. */
  sentenceWords: ReadonlySet<string>;
  clauseWords: ReadonlySet<string>;
  /** Lower-cased words in the clause strictly before the token. */
  clauseWordsBefore: ReadonlySet<string>;
}
/** How a rule treats letter case of the source token. */
export type CaseMode =
  | 'any' // case-insensitive
  | 'lower' // only exact lower-case (or Title-case at sentence start)
  | 'exact'; // only the literal spelling
export interface SpeechRule {
  id: string;
  terms: string[];
  spoken: string | ((c: RuleContext) => string);
  category: string;
  caseMode: CaseMode;
  when?: (c: RuleContext) => boolean;
  /** When true, only applied in TTS mode so card/subtitle text keeps original spelling. */
  ttsOnly?: boolean;
  note?: string;
}
export interface PhraseRule {
  id: string;
  words: string[];
  spoken: string;
  category: string;
}
const set = (...xs: string[]) => new Set(xs);
const p = (c: RuleContext) => c.prevSameClause?.lower ?? '';
const n = (c: RuleContext) => c.nextSameClause?.lower ?? '';
const has = (xs: ReadonlySet<string>, ...candidates: string[]) =>
  candidates.some((x) => xs.has(x));
export const NEGATORS = set(
  'kh',
  'kp',
  'k',
  'ko',
  'khum',
  'không',
  'khong',
  'chẳng',
  'chả',
  'chưa',
  'đừng',
);
const SUBJECTS = set(
  'tôi',
  'tui',
  'tao',
  'tớ',
  'mình',
  'em',
  'anh',
  'chị',
  'mày',
  'nó',
  'họ',
  'bạn',
  'cậu',
  'mk',
  't',
  'b',
  'c',
  'e',
  'a',
  'm',
  'ai',
  'mn',
  'mng',
  'ta',
);
const VI_NUM_WORDS = set(
  'không',
  'một',
  'hai',
  'ba',
  'bốn',
  'năm',
  'sáu',
  'bảy',
  'tám',
  'chín',
  'mười',
  'mươi',
  'mốt',
  'lăm',
  'trăm',
  'nghìn',
  'triệu',
  'tỷ',
);
const isNumeric = (s: string) => /^\d/.test(s);
const isNumericOrSpokenNumber = (s: string) =>
  isNumeric(s) || VI_NUM_WORDS.has(s);
/** True if the token is directly glued to `-`, `/`, or `.` (e.g. K-pop, AC/DC, v/v). */
const gluedPunct = (c: RuleContext) => {
  const before = c.token.start > 0 ? c.text[c.token.start - 1] : '';
  const after = c.token.end < c.text.length ? c.text[c.token.end] : '';
  const gluedBefore = before === '-' || before === '/' || before === '.';
  const gluedAfter = after === '-' || after === '/';
  return gluedBefore || gluedAfter;
};
const OFFICE_CTX = set(
  'khối',
  'làm',
  'nhân',
  'viên',
  'ngồi',
  'việc',
  'công',
  'tuyển',
  'ứng',
  'vị',
  'trí',
  'job',
  'cty',
  'hr',
  'kcn',
  'phòng',
  'ban',
  'nhà',
  'máy',
  'xưởng',
  'lương',
  'lãnh',
  'đạo',
  'sếp',
  'bằng',
  'cấp',
  'yêu',
  'cầu',
  'yc',
  'ngoại',
  'ngữ',
  'chuyền',
  'sản',
  'xuất',
  'part',
  'time',
  'ca',
  'đa',
  'số',
  'nghiệp',
  'khu',
);
const PLACE_PREV = set(
  'ở',
  'tại',
  'ra',
  'về',
  'lên',
  'vào',
  'trên',
  'dưới',
  'đi',
  'tới',
  'đến',
  'từ',
  'ngoài',
  'giữa',
  'quê',
  'tp',
  'xuống',
  'phố',
  'bên',
  'vực',
  'dân',
  'người',
  'lương',
  'tuyển',
  'chợ',
  'đất',
);
const EDU_CTX = set(
  'bằng',
  'học',
  'trường',
  'tốt',
  'nghiệp',
  'sinh',
  'viên',
  'ra',
  'xong',
  'thi',
  'đậu',
  'trượt',
  'cao',
  'đẳng',
  'ngành',
  'khoa',
  'giảng',
);
const HOW_MANY_NEXT = set(
  'tuổi',
  'tiền',
  'người',
  'cái',
  'lần',
  'năm',
  'tháng',
  'ngày',
  'giờ',
  'phút',
  'tiếng',
  'kg',
  'km',
  'lương',
);
const SENTENCE_FINAL_CLITICS = set(
  'ạ',
  'nhỉ',
  'vậy',
  'thế',
  'hả',
  'nè',
  'nhé',
  'nha',
  'hông',
  'hong',
);
const LETTER_BLOCK_PREV = set(
  'vitamin',
  'nhóm',
  'loại',
  'hạng',
  'mr',
  'ms',
  'mrs',
  'lớp',
  'khu',
  'cổng',
  'tòa',
  'chữ',
  'điểm',
  'bảng',
  'ca',
  'mã',
  'size',
  'cỡ',
  'độ',
  'tầng',
  'lô',
  'dãy',
  'bến',
  'nhà',
  'phòng',
  'số',
  'âm',
  'biến',
  'phần',
  'phím',
  'nút',
  'kính',
);
const BH_INSURANCE_PREV = set(
  'đóng',
  'mua',
  'nộp',
  'hưởng',
  'thẻ',
  'sổ',
  'mức',
  'phí',
  'gói',
  'tiền',
  'trợ',
  'rút',
  'cắt',
  'thiếu',
  'đủ',
  'độ',
  'lương',
  'thuế',
  'quyền',
  'gia',
  'chế',
);
const BH_INSURANCE_NEXT = set('xã', 'y', 'thất', 'nhân', 'tai', 'đầy');
const BH_NEVER_BLOCK_PREV = set(
  'có',
  'đóng',
  'mua',
  'nộp',
  'hưởng',
  'thẻ',
  'sổ',
  'làm',
  'biết',
  'bt',
  'nhận',
  'rút',
  'gia',
  'được',
  'đc',
  'cần',
  'thiếu',
  'mất',
  'hết',
);
const WORK_CTX = set(
  'làm',
  'việc',
  'cty',
  'kcn',
  'tuyển',
  'vị',
  'trí',
  'lương',
  'manager',
  'cskh',
  'tiếng',
  'job',
  'hr',
  'qa',
  'qc',
  'phòng',
  'xưởng',
  'nhà',
);

/** Single-token rules, evaluated in this order for each term (first match wins). */
export const SPEECH_RULES: SpeechRule[] = [
  // The surrounding grammatical slots, not the initials, license these readings.
  // Exclude technical letter names and compounds, e.g. R&D, kh/h, R Studio.
  ...([
    ['NEGATION', ['kh'], 'không', (c: RuleContext) =>
      !has(set('mã','tên','số','nhóm','mục','loại','ds','sđt','từng','khách'),p(c)) &&
      (has(set('có','cần','thể','được','đc','phải','đủ','làm','biết','hiểu','nên','đi','tệ','muốn','thích','chịu','dám','yêu','ra','mất','ai','lương','nghĩ','bao','nỡ','ngờ'),n(c)) ||
      (!c.nextSameClause && !!p(c) && (c.endsWithQuestion || has(set('được','có','đc','phải'),p(c)))))],
    ['PERSON', ['ng'], 'người', (c: RuleContext) =>
      has(set('cho','nhận','gặp','dành','nhiều','mấy','vài','những','mọi','từng','một','hai','mỗi','thuê','cần','tìm','tuyển','kiểu','gọi'),p(c)) ||
      has(set('ta','khác','ấy','này','đó','lớn','thân','yêu','quen','tuyển','dùng','mới','cũ','làm','việt','hàn'),n(c))],
    ['SEQUENCE', ['r'], 'rồi', (c: RuleContext) =>
      !!p(c) && !isNumeric(p(c)) && !LETTER_BLOCK_PREV.has(p(c)) &&
      !has(set('chữ','điểm','hàm','biến','ngôn','hạng','đường','lệnh','nhãn','trục','phím'),p(c)) &&
      has(set('mới','lại','hẵng','thì','sau','làm','đi','viết','nghỉ','còn','mà','vẫn','cũng','các'),n(c))],
    ['RELATION', ['vs'], 'với', (c: RuleContext) =>
      !!p(c) && !isNumeric(p(c)) && !isNumeric(n(c)) &&
      (has(set('cùng','chung','nói','kèm','hợp','kể','sánh','chiếu','ứng','so','đổi','nhau','hỏi','chuyện','chia','sẻ','còn'),p(c)) && !!n(c) ||
       has(set('lý','mình','tôi','bạn','tớ','em','anh','chị','họ','nhau'),n(c)) &&
         !has(set('đấu','trận','đội','game','clb','tuyển'),p(c)) &&
         !/(?:^|\s)(?:trận|giao hữu|giao tranh|giải đấu|tranh tài|tỉ số|tỷ số)(?!\p{L})/iu.test(c.text) ||
       !n(c) && has(set('ạ','nha','nhé'),c.next?.lower??'') && c.clauseWordsBefore.has('xin') ||
       has(set('ạ','nha','nhé'),n(c)) && c.clauseWordsBefore.has('xin'))],
    ['QUESTION', ['v'], 'vậy', (c: RuleContext) => !LETTER_BLOCK_PREV.has(p(c)) &&
      (!n(c) && has(set('gì','nào','đâu','sao','thế','ai','chưa','không','hả'),p(c)) ||
       c.endsWithQuestion && !n(c) && has(set('cao','được','hay','tệ','khó','dễ','vui','buồn','lâu','nhanh','chậm','nhiều'),p(c)) ||
       p(c)==='kiểu' && /^đó+$/u.test(n(c)))],
    ['EXPERIENCE', ['kn'], 'kinh nghiệm', (c: RuleContext) =>
      has(set('năm','tháng'),p(c)) && !has(set('mềm','cứng','sống'),n(c))],
    ['HIRING', ['pv'], 'phỏng vấn', (c: RuleContext) =>
      has(set('đi','vòng','lịch','buổi','hẹn','từng','đến','vào','gọi'),p(c)) &&
      /(?:tuyển|xin việc|ứng viên|công ty|cty|vị trí|nhà tuyển dụng|intern|nhân sự)/iu.test(c.text)],
    ['EMPLOYEE', ['nv'], 'nhân viên', (c: RuleContext) =>
      has(set('mới','cũ','bán','văn','kinh','chính'),n(c)) &&
      /(?:công ty|cty|quy trình|tuyển|việc|lương|sếp)/iu.test(c.text)],
    ['COMPLETED', ['r'], 'rồi', (c:RuleContext) =>
      has(set('xong','xg','hiểu','thấy','học','biết','gặp','nghe','được','đc','nói','lâu','ăn','nghỉ'),p(c)) &&
      has(set('tôi','mình','tui','bạn','em','anh','chị','họ','người','ng','muốn'),n(c))],
    ['SCHOOL', ['trg'], 'trường', (c: RuleContext) =>
      has(set('mình','tôi','tui','em','bạn'),n(c)) && /(?:học bổng|sinh viên|học phí|giáo viên|năm học)/iu.test(c.text)],
    ['PUPIL', ['hs'], 'học sinh', (c: RuleContext) => has(set('cho','các','dạy','mấy','em'),p(c)) &&
      /(?:giáo viên|thầy|cô giáo|câu hỏi|lớp học|học bài|học sinh)/iu.test(c.text)],
    ['JOB', ['cv'], 'công việc', (c:RuleContext) =>
      /^(?:\s+(?:khác|mới|hiện tại|văn phòng|chuyên môn|bàn giấy|tay chân|kinh doanh))(?!\p{L})/iu.test(c.text.slice(c.token.end)) &&
      /(?:^|\s)(?:các|làm|đổi|tìm|sang|chuyển|nhận|về|đảm nhận|muốn|với)\s+$/iu.test(c.text.slice(0,c.token.start))],
    ['NOW', ['bh'], 'bây giờ', (c: RuleContext) =>
      (has(set('sao','nào','ntn','gì'),p(c)) && (!n(c)||n(c)==='huhu') ||
       c.clauseStart && has(set('mình','tôi','em','tui','phải'),n(c))) &&
       !/(?:bảo hiểm|bảo hành|đóng phí)/iu.test(c.text)],
  ] as const).map(([id,terms,spoken,applies])=>({
    id:'SOCIAL-'+id,terms:[...terms],spoken,category:'TEENCODE',caseMode:'lower' as const,ttsOnly:true,
    when:(c:RuleContext)=>!gluedPunct(c) && !/[&@#]/u.test(c.text[c.token.end]||'') &&
      !/[&@#]/u.test(c.text[c.token.start-1]||'') && applies(c),
  })),
  {
    id: 'CTX-C-CHI-SELF-ADDRESS',
    terms: ['c'],
    spoken: 'chị',
    category: 'TEENCODE',
    caseMode: 'any',
    ttsOnly: true,
    when: (c) => c.clauseStart && has(set('làm','học','dạy','từng','đã'), n(c)) &&
      /(?<![\p{L}\p{N}_])(?:thì\s+)?chị\s+(?:nghĩ|khuyên|thấy|nói|cũng)(?![\p{L}\p{N}_])/iu
        .test(c.text.slice(c.token.end).split(/[.!?;\n]/u,1)[0]),
  },
  {
    id: 'CTX-E-EM-ADDRESS',
    terms: ['e'],
    spoken: 'em',
    category: 'TEENCODE',
    caseMode: 'lower',
    ttsOnly: true,
    when: (c) => has(set('nên','định','muốn','xin','cảm'), n(c)) &&
      has(c.sentenceWords,'chị','anh','em','dạ','ạ') && !gluedPunct(c),
  },
  {
    id: 'CTX-NYC-RELATIONSHIP',
    terms: ['nyc'],
    spoken: 'người yêu cũ',
    category: 'TEENCODE',
    caseMode: 'lower',
    ttsOnly: true,
    when: (c) => has(c.sentenceWords,'chia','tay','ctay','yêu','hẹn','quên','quen'),
  },
  {
    id: 'CTX-CTAY-RELATIONSHIP',
    terms: ['ctay'],
    spoken: 'chia tay',
    category: 'TEENCODE',
    caseMode: 'lower',
    ttsOnly: true,
    when: (c) => has(c.sentenceWords,'nyc','yêu','hẹn','quên','quen'),
  },
  {
    id: 'TEEN-NGDEP',
    terms: ['ngđẹp'],
    spoken: 'người đẹp',
    category: 'TEENCODE',
    caseMode: 'lower',
    ttsOnly: true,
  },
  {
    id: 'CTX-CGAI-PERSON',
    terms: ['cgai'],
    spoken: 'con gái',
    category: 'TEENCODE',
    caseMode: 'lower',
    ttsOnly: true,
    when: (c) => has(set('nếu','là','mấy','các','bạn'), p(c)) &&
      (c.clauseEnd || has(set('làm','học','thì','nên','thích','muốn'), n(c))),
  },
  {
    id: 'CTX-BST-FASHION',
    terms: ['BST','bst'],
    spoken: 'bộ sưu tập',
    category: 'ABBREVIATION',
    caseMode: 'exact',
    ttsOnly: true,
    when: (c) => !has(c.sentenceWords,'cây','nhị','phân','thuật','toán') &&
      ((c.sentenceWords.has('thời')&&c.sentenceWords.has('trang')) ||
        c.sentenceWords.has('lookbook') ||
        (c.sentenceWords.has('sàn')&&c.sentenceWords.has('diễn'))),
  },
  {
    id: 'CTX-TRL',
    terms: ['trl'],
    spoken: 'trả lời',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) => !gluedPunct(c) && (['có', 'phải', 'sẽ', 'thể', 'xin'].includes(p(c)) ||
      ['bác', 'bạn', 'tin', 'câu', 'giúp', 'luôn'].includes(n(c))),
  },
  {
    id: 'CTX-MTR',
    terms: ['mtr'],
    spoken: 'môi trường',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) => !gluedPunct(c) &&
      (c.clauseWords.has('kcn') || ['ổn', 'làm', 'học', 'độc'].includes(n(c)) ||
        (c.clauseWords.has('khu') && c.clauseWords.has('nghiệp'))),
  },
  {
    id: 'CTX-NHG',
    terms: ['nhg'],
    spoken: 'nhưng',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) => !gluedPunct(c) && (n(c)==='mà' || SUBJECTS.has(n(c)) || n(c)==='mọi'),
  },
  {
    id: 'ABBR-TRVIA',
    terms: ['trvia'],
    spoken: 'trộm vía',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) => !gluedPunct(c),
  },
  {
    id: 'CTX-GTH',
    terms: ['gth'],
    spoken: 'giới thiệu',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) => !gluedPunct(c) && (['về', 'bản', 'cho', 'qua'].includes(n(c)) ||
      ['xin', 'được', 'đc', 'nhờ'].includes(p(c))),
  },
  {
    id: 'CTX-VS-SHARED-ACTION',
    terms: ['vs'],
    spoken: 'với',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    ttsOnly: true,
    when: (c) => !gluedPunct(c) && SUBJECTS.has(n(c)) &&
      /(?:^|[^\p{L}])(?:ngồi cùng bàn|ở chung|làm chung|đi cùng|trò chuyện|tâm sự|chia sẻ)\s*$/iu
        .test(c.text.slice(Math.max(0,c.token.start-38),c.token.start)),
  },
  {
    id: 'CTX-VS',
    terms: ['vs'],
    spoken: 'với',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) => !gluedPunct(c) && (
      (p(c)==='à' && n(c)==='là') ||
      (['cty', 'ty'].includes(p(c)) && n(c)==='làm' && c.clauseWords.has('về')) ||
      (['nói', 'đổi', 'quen', 'hợp'].includes(p(c)) && ['bạn', 'anh', 'chị', 'em', 'mình', 'họ'].includes(n(c)))
    ),
  },
  {
    id: 'ABBR-XDINH',
    terms: ['xđinh', 'xđịnh', 'xdinh'],
    spoken: 'xác định',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) => !gluedPunct(c),
  },
  {
    id: 'CTX-LQUAN',
    terms: ['lquan'],
    spoken: 'liên quan',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) => !gluedPunct(c) && ['trtiep', 'trực', 'đến', 'tới'].includes(n(c)),
  },
  {
    id: 'CTX-TRTIEP',
    terms: ['trtiep'],
    spoken: 'trực tiếp',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) => !gluedPunct(c) && (['đến', 'tới'].includes(n(c)) || ['lquan', 'quan'].includes(p(c))),
  },
  // ---------- Safe mappings (no context needed) ----------
  {
    id: 'TYPO-VIERJC',
    terms: ['vierjc'],
    spoken: 'việc',
    category: 'TYPO',
    caseMode: 'any',
  },
  {
    id: 'ABBR-CMT',
    terms: ['cmt'],
    spoken: 'bình luận',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'TEEN-KO',
    terms: ['ko', 'khum'],
    spoken: 'không',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-DC-DIACRITIC',
    terms: ['đc'],
    spoken: 'được',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-DC-ASCII',
    terms: ['dc'],
    spoken: 'được',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      !!(c.prev || c.next) &&
      !gluedPunct(c) &&
      !isNumeric(p(c)) &&
      !isNumeric(n(c)) &&
      !has(set('washington', 'ac', 'marvel', 'comics', 'nguồn', 'điện'), p(c)),
    note: 'Lower-case dc in Vietnamese clauses; DC/D.C./AC/DC/Washington dc are left alone.',
  },
  {
    id: 'TEEN-NMA',
    terms: ['nma', 'nhma'],
    spoken: 'nhưng mà',
    category: 'TEENCODE',
    caseMode: 'any',
  },
  {
    id: 'TEEN-MN',
    terms: ['mn', 'mng'],
    spoken: 'mọi người',
    category: 'TEENCODE',
    caseMode: 'any',
    when: (c) => !has(set('nguyên', 'tố'), p(c)),
  },
  {
    id: 'TEEN-NGTA',
    terms: ['ngta'],
    spoken: 'người ta',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-BTHG',
    terms: ['bthg', 'bth'],
    spoken: 'bình thường',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-NTN',
    terms: ['ntn'],
    spoken: 'như thế nào',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'CTX-VD',
    terms: ['vd'],
    spoken: (c) =>
      has(
        set('thấy', 'xem', 'coi', 'quay', 'đăng', 'up', 'clip', 'cái', 'mấy', 'lướt'),
        p(c),
      )
        ? 'video'
        : 'ví dụ',
    category: 'ABBREVIATION',
    caseMode: 'any',
    when: (c) => !!(c.prev || c.next) && !gluedPunct(c),
    note: 'vd -> video after watch/media verbs (e.g. thấy vd trên tiktok), ví dụ otherwise.',
  },
  {
    id: 'ABBR-BSI',
    terms: ['bsi', 'bsĩ'],
    spoken: 'bác sĩ',
    category: 'ABBREVIATION',
    caseMode: 'any',
    when: (c) => !gluedPunct(c),
  },
  {
    id: 'CTX-BS',
    terms: ['bs'],
    spoken: 'bác sĩ',
    category: 'ABBREVIATION',
    caseMode: 'any',
    when: (c) =>
      !gluedPunct(c) &&
      (has(
        c.sentenceWords,
        'mổ',
        'phẫu',
        'thuật',
        'pt',
        'bệnh',
        'viện',
        'khám',
        'thuốc',
        'ca',
        'trực',
        'phụ',
      ) ||
        has(
          set('ông', 'bà', 'anh', 'chị', 'cô', 'chú', 'mấy', 'các', 'để', 'mà', 'nếu', 'hỏi', 'gặp'),
          p(c),
        )),
  },
  {
    id: 'CTX-PT-SURGERY',
    terms: ['pt'],
    spoken: 'phẫu thuật',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) =>
      !gluedPunct(c) &&
      has(
        c.sentenceWords,
        'mổ',
        'bác',
        'sĩ',
        'bs',
        'bsi',
        'bệnh',
        'viện',
        'phòng',
        'ca',
        'trực',
      ),
  },
  {
    id: 'TEEN-CX',
    terms: ['cx'],
    spoken: 'cũng',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-CHX',
    terms: ['chx'],
    spoken: 'chưa',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-TRC',
    terms: ['trc'],
    spoken: 'trước',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-THIK',
    terms: ['thik'],
    spoken: 'thích',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-HNAY',
    terms: ['hnay'],
    spoken: 'hôm nay',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-HQUA',
    terms: ['hqua'],
    spoken: 'hôm qua',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-NCH',
    terms: ['nch'],
    spoken: 'nói chuyện',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-DAG',
    terms: ['đag'],
    spoken: 'đang',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-AE',
    terms: ['ae'],
    spoken: 'anh em',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-INFO',
    terms: ['in4'],
    spoken: 'in phô',
    category: 'TEENCODE',
    caseMode: 'lower',
  },
  {
    id: 'TEEN-J',
    terms: ['j'],
    spoken: 'gì',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      !!(c.prev || c.next) &&
      !gluedPunct(c) &&
      !isNumeric(p(c)) &&
      !LETTER_BLOCK_PREV.has(p(c)),
  },
  {
    id: 'ABBR-CTY',
    terms: ['cty'],
    spoken: 'công ty',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-KCN',
    terms: ['kcn'],
    spoken: 'khu công nghiệp',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-NNA',
    terms: ['nna'],
    spoken: 'ngôn ngữ Anh',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-YC',
    terms: ['yc'],
    spoken: 'yêu cầu',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-SX',
    terms: ['sx'],
    spoken: 'sản xuất',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-XNK',
    terms: ['xnk'],
    spoken: 'xuất nhập khẩu',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-HR',
    terms: ['hr'],
    spoken: 'nhân sự',
    category: 'ABBREVIATION',
    caseMode: 'any',
    when: (c) => !isNumericOrSpokenNumber(p(c)),
  },
  {
    id: 'ABBR-CSKH',
    terms: ['cskh'],
    spoken: 'chăm sóc khách hàng',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-CTV',
    terms: ['ctv'],
    spoken: 'cộng tác viên',
    category: 'ABBREVIATION',
    caseMode: 'lower',
  },
  {
    id: 'ABBR-SDT',
    terms: ['sdt', 'sđt'],
    spoken: 'số điện thoại',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-STK',
    terms: ['stk'],
    spoken: 'số tài khoản',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-BHXH',
    terms: ['bhxh'],
    spoken: 'bảo hiểm xã hội',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-BHYT',
    terms: ['bhyt'],
    spoken: 'bảo hiểm y tế',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-BHTN',
    terms: ['bhtn'],
    spoken: 'bảo hiểm thất nghiệp',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-THPT',
    terms: ['thpt'],
    spoken: 'trung học phổ thông',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-THCS',
    terms: ['thcs'],
    spoken: 'trung học cơ sở',
    category: 'ABBREVIATION',
    caseMode: 'any',
  },
  {
    id: 'ABBR-TPHCM',
    terms: ['tphcm'],
    spoken: 'Thành phố Hồ Chí Minh',
    category: 'PLACE',
    caseMode: 'any',
  },
  {
    id: 'PLACE-HCM',
    terms: ['hcm'],
    spoken: 'Hồ Chí Minh',
    category: 'PLACE',
    caseMode: 'any',
  },
  {
    id: 'PLACE-VN',
    terms: ['vn'],
    spoken: 'Việt Nam',
    category: 'PLACE',
    caseMode: 'any',
  },
  // ---------- Technical pronunciation (acronyms read as letters) ----------
  {
    id: 'PRON-QA',
    terms: ['qa'],
    spoken: 'kiu ây',
    category: 'ACRONYM',
    caseMode: 'any',
  },
  {
    id: 'PRON-QC',
    terms: ['qc'],
    spoken: 'kiu xi',
    category: 'ACRONYM',
    caseMode: 'any',
  },
  {
    id: 'PRON-IQC',
    terms: ['iqc'],
    spoken: 'ai kiu xi',
    category: 'ACRONYM',
    caseMode: 'any',
  },
  {
    id: 'PRON-OQC',
    terms: ['oqc'],
    spoken: 'âu kiu xi',
    category: 'ACRONYM',
    caseMode: 'any',
  },
  {
    id: 'PRON-FDI',
    terms: ['fdi'],
    spoken: 'ép đi ai',
    category: 'ACRONYM',
    caseMode: 'any',
  },
  {
    id: 'PRON-NEU',
    terms: ['NEU'],
    spoken: 'en e u',
    category: 'ACRONYM',
    caseMode: 'exact',
  },
  {
    id: 'PRON-FTU',
    terms: ['FTU'],
    spoken: 'ép tê u',
    category: 'ACRONYM',
    caseMode: 'exact',
  },
  {
    id: 'PRON-PM',
    terms: ['PM'],
    spoken: 'pi em',
    category: 'ACRONYM',
    caseMode: 'exact',
    when: (c) => !isNumericOrSpokenNumber(p(c)),
  },
  {
    id: 'PRON-CEO',
    terms: ['ceo'],
    spoken: 'xi i âu',
    category: 'ACRONYM',
    caseMode: 'any',
  },
  {
    id: 'PRON-KPI',
    terms: ['kpi'],
    spoken: 'ca pi ai',
    category: 'ACRONYM',
    caseMode: 'any',
  },
  // ---------- Context-sensitive: negation `k` ----------
  {
    id: 'CTX-K-NEG-NEXT-WORD',
    terms: ['k'],
    spoken: 'không',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) => {
      const next = c.nextSameClause;
      return (
        !!next &&
        !gluedPunct(c) &&
        /^\p{L}+$/u.test(next.text) &&
        !(next.text.length === 1 && /\p{Lu}/u.test(next.text)) &&
        !isNumeric(p(c)) &&
        !LETTER_BLOCK_PREV.has(p(c))
      );
    },
    note: 'k followed by a word in the same clause (not glued by -/.) is negation "không".',
  },
  {
    id: 'CTX-K-NEG-FINAL',
    terms: ['k'],
    spoken: 'không',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      !c.nextSameClause &&
      !!c.prevSameClause &&
      !gluedPunct(c) &&
      !isNumeric(p(c)) &&
      !LETTER_BLOCK_PREV.has(p(c)) &&
      (c.endsWithQuestion ||
        has(set('gì', 'nào', 'sao', 'ai', 'đâu', 'chưa'), p(c)) ||
        has(c.clauseWordsBefore, 'có', 'đc', 'dc', 'được', 'phải', 'biết', 'bt') ||
        SENTENCE_FINAL_CLITICS.has(p(c))),
    note: 'Clause-final k is a question particle when the clause has question evidence.',
  },
  // ---------- Context-sensitive: bh ----------
  {
    id: 'CTX-BH-INSURANCE',
    terms: ['bh'],
    spoken: 'bảo hiểm',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) => BH_INSURANCE_PREV.has(p(c)) || BH_INSURANCE_NEXT.has(n(c)),
  },
  {
    id: 'CTX-BH-NEVER',
    terms: ['bh'],
    spoken: 'bao giờ',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      NEGATORS.has(p(c)) ||
      (has(c.clauseWordsBefore, 'chưa', 'chẳng', 'chả') &&
        !BH_NEVER_BLOCK_PREV.has(p(c)) &&
        (!c.nextSameClause ||
          has(
            set('nên', 'mà', 'thì', 'cả', 'hết', 'luôn', 'đâu', 'đó', 'nhé', 'nha', 'ạ'),
            n(c),
          ))),
    note: 'Direct negation (k bh, chưa bh) or "chưa [action] bh" = "bao giờ"; never fires on "k có bh".',
  },
  {
    id: 'CTX-BH-NOW',
    terms: ['bh'],
    spoken: 'bây giờ',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      (c.clauseStart ||
        has(set('mà', 'nhưng', 'nên', 'còn', 'chứ', 'từ', 'đến', 'tới'), p(c))) &&
      (has(set('đang', 'vẫn', 'đã', 'sắp', 'phải'), n(c)) ||
        (!c.endsWithQuestion && n(c) === 'mới') ||
        (SUBJECTS.has(n(c)) &&
          has(
            set(
              'đang',
              'vẫn',
              'đã',
              'mới',
              'còn',
              'phải',
              'cũng',
              'sẽ',
              'không',
              'ko',
              'k',
              'chán',
              'mệt',
              'làm',
              'ở',
              'sống',
              'học',
              'thấy',
            ),
            c.nextSameClause ? nextAfter(c) : '',
          ))),
  },
  {
    id: 'CTX-BH-NOW-TIME-CONTRAST',
    terms: ['bh'],
    spoken: 'bây giờ',
    category: 'TEENCODE',
    caseMode: 'lower',
    ttsOnly: true,
    when: (c) => !c.endsWithQuestion && (
      (c.clauseStart && /^(?:không|ko|k)\s+(?:còn|thể|thoát|muốn|dám)\b/iu
        .test(c.text.slice(c.token.end).trimStart())) ||
      (has(c.clauseWordsBefore,'trước','xưa') &&
        /^(?:[^.!?;\r\n]{1,75})\s+nào\s+cũng\s/iu.test(c.text.slice(c.token.end)))
    ),
  },
  {
    id: 'CTX-BH-WHEN-QUESTION',
    terms: ['bh'],
    spoken: 'bao giờ',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      (c.clauseStart || has(set('tới', 'đến', 'biết', 'bt', 'hỏi'), p(c))) &&
      c.endsWithQuestion &&
      !!c.nextSameClause &&
      !has(set('đang', 'vẫn', 'đã', 'còn'), n(c)),
  },
  // ---------- Context-sensitive: bt ----------
  {
    id: 'CTX-BT-KNOW-NEG',
    terms: ['bt'],
    spoken: 'biết',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) => NEGATORS.has(p(c)),
  },
  {
    id: 'CTX-BT-KNOW-DONE',
    terms: ['bt'],
    spoken: 'biết',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      n(c) === 'rồi' && (c.clauseStart || SUBJECTS.has(p(c)) || p(c) === 'đã'),
  },
  {
    id: 'CTX-BT-KNOW-WH',
    terms: ['bt'],
    spoken: 'biết',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      (c.clauseStart || SUBJECTS.has(p(c))) &&
      has(
        set('gì', 'ai', 'đâu', 'sao', 'cách', 'rõ', 'chắc', 'nên', 'thế', 'đc', 'dc', 'được'),
        n(c),
      ),
  },
  {
    id: 'CTX-BT-KNOW-COMPLEMENT',
    terms: ['bt'],
    spoken: 'biết',
    category: 'TEENCODE',
    caseMode: 'lower',
    ttsOnly: true,
    when: (c) => (
      SUBJECTS.has(p(c)) && SUBJECTS.has(n(c)) && has(set('đã','đang','sẽ','phải','vừa'),nextAfter(c))
    ) || (
      p(c)==='chỉ' && /^(?:một|1)\s+(?:vài|số)\s+\p{L}/iu.test(c.text.slice(c.token.end).trimStart())
    ),
  },
  {
    id: 'CTX-BT-NORMAL',
    terms: ['bt'],
    spoken: 'bình thường',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      n(c) !== 'rồi' &&
      ((has(set('cũng', 'vẫn', 'khá', 'rất', 'hơi', 'cực'), p(c)) &&
        (!c.nextSameClause ||
          has(
            set('thôi', 'mà', 'lắm', 'thế', 'hà', 'ạ', 'à', 'nhé', 'nha', 'nhỉ'),
            n(c),
          ))) ||
        has(set('như', 'ngày', 'lúc', 'người'), p(c))),
  },
  // ---------- Context-sensitive: places, workplace, school ----------
  {
    id: 'CTX-VP-OFFICE',
    terms: ['vp'],
    spoken: 'văn phòng',
    category: 'ABBREVIATION',
    caseMode: 'any',
    when: (c) =>
      has(set('khối', 'làm', 'ngồi', 'đi', 'vào', 'ra', 'nhân', 'viên', 'ở'), p(c)) ||
      has(c.sentenceWords, ...OFFICE_CTX),
  },
  {
    id: 'CTX-HN-PLACE',
    terms: ['hn'],
    spoken: 'Hà Nội',
    category: 'PLACE',
    caseMode: 'any',
    when: (c) =>
      PLACE_PREV.has(p(c)) ||
      (has(set('hay', 'hoặc'), n(c)) && !!c.prevSameClause) ||
      has(set('hcm', 'tphcm', 'sài', 'đà', 'hải'), n(c)),
  },
  {
    id: 'CTX-DH-UNIVERSITY',
    terms: ['đh'],
    spoken: 'đại học',
    category: 'ABBREVIATION',
    caseMode: 'any',
    when: (c) => has(c.sentenceWords, ...EDU_CTX),
  },
  {
    id: 'CTX-CD-COLLEGE',
    terms: ['cđ'],
    spoken: 'cao đẳng',
    category: 'ABBREVIATION',
    caseMode: 'any',
    when: (c) => has(c.sentenceWords, ...EDU_CTX),
  },
  {
    id: 'CTX-SV-STUDENT',
    terms: ['sv'],
    spoken: 'sinh viên',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) => n(c) === 'năm' || has(c.sentenceWords, ...EDU_CTX),
  },
  // ---------- Context-sensitive: workplace shorthand ----------
  {
    id: 'CTX-KN-EXPERIENCE',
    terms: ['kn'],
    spoken: 'kinh nghiệm',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) =>
      !has(set('giao', 'mềm', 'đàm', 'thuyết', 'lãnh'), n(c)) &&
      (isNumeric(n(c)) ||
        has(c.clauseWordsBefore, ...NEGATORS, 'ít', 'nhiều', 'thiếu') ||
        (p(c) === 'có' && has(c.sentenceWords, ...WORK_CTX))),
  },
  {
    id: 'CTX-KN-SKILL',
    terms: ['kn'],
    spoken: 'kỹ năng',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) => has(set('giao', 'mềm', 'đàm', 'thuyết', 'lãnh'), n(c)),
  },
  {
    id: 'CTX-NV-STAFF',
    terms: ['nv'],
    spoken: 'nhân viên',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) =>
      has(
        set('văn', 'kinh', 'bán', 'kế', 'kho', 'sản', 'hành', 'kỹ', 'hỗ', 'giao', 'thu', 'tuyển'),
        n(c),
      ) || has(set('tuyển', 'thiếu', 'cần', 'các', 'những', 'mỗi', 'tìm'), p(c)),
  },
  {
    id: 'CTX-HS-DOCUMENT',
    terms: ['hs'],
    spoken: 'hồ sơ',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) => has(set('nộp', 'sung', 'bị', 'thiếu', 'duyệt', 'gửi', 'lập', 'bộ'), p(c)),
  },
  {
    id: 'CTX-CV-WORK',
    terms: ['cv'],
    spoken: 'công việc',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) =>
      has(set('phối', 'giao', 'lý', 'thành', 'độ', 'nhiều', 'bận', 'đổi'), p(c)) ||
      has(set('nội', 'tuyển', 'hành'), n(c)),
  },
  {
    id: 'CTX-CV-RESUME',
    terms: ['cv'],
    spoken: 'xi vi',
    category: 'ACRONYM',
    caseMode: 'any',
    when: (c) =>
      has(
        set('nộp', 'gửi', 'viết', 'sửa', 'chỉnh', 'nhật', 'update', 'apply', 'review', 'lọc', 'duyệt','rải'),
        p(c),
      ),
  },
  {
    id: 'CTX-PV-INTERVIEW',
    terms: ['pv'],
    spoken: 'phỏng vấn',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) =>
      has(set('đi', 'vòng', 'buổi', 'lịch', 'hẹn', 'qua', 'trượt', 'đậu', 'mời', 'cuộc','lúc','gọi','đến','tới'), p(c)) &&
      (!has(set('lúc','gọi','đến','tới'),p(c)) ||
        /(?:tuyển|công ty|cty|lương|intern|xin việc|ứng viên|vị trí)/iu.test(c.text)),
  },
  {
    id: 'CTX-DT-PHONE',
    terms: ['đt'],
    spoken: 'điện thoại',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) =>
      has(set('gọi', 'số', 'cầm', 'dùng', 'xài', 'sửa', 'đổi', 'nhắn', 'bằng', 'trên'), p(c)),
  },
  {
    id: 'CTX-BN-HOWMANY',
    terms: ['bn'],
    spoken: 'bao nhiêu',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      HOW_MANY_NEXT.has(n(c)) ||
      (c.endsWithQuestion &&
        !c.nextSameClause &&
        has(set('là', 'được', 'hết', 'mất', 'tốn', 'lương', 'giá'), p(c))),
  },
  {
    id: 'CTX-NH-BUT',
    terms: ['nh'],
    spoken: 'nhưng',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      !!c.prevSameClause &&
      !has(set('có', 'rất', 'quá', 'hơi', 'khá', 'bao', 'ít', 'cần', 'thêm'), p(c)) &&
      (has(set('mà', 'sẽ', 'đã', 'đang', 'vẫn', 'không', 'ko', 'k', 'chưa', 'lại'), n(c)) ||
        (!!c.nextSameClause &&
          has(set('sẽ', 'vẫn', 'không', 'ko', 'k', 'chưa'), nextAfter(c)))),
  },
  {
    id: 'CTX-TRG-IN',
    terms: ['trg'],
    spoken: 'trong',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      has(
        set(
          'kcn',
          'cty',
          'nhà',
          'xưởng',
          'nhóm',
          'đó',
          'này',
          'khi',
          'lúc',
          'thời',
          'vòng',
          'một',
          'những',
          'các',
          'ngày',
          'tuần',
          'tháng',
          'năm',
          'đời',
        ),
        n(c),
      ) || isNumeric(n(c)),
  },
  {
    id: 'CTX-TRG-SCHOOL',
    terms: ['trg'],
    spoken: 'trường',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) =>
      has(set('ra', 'vào', 'học', 'nghỉ', 'đến', 'tới', 'cùng', 'ngôi', 'cổng'), p(c)) ||
      has(set('đh', 'đại', 'cao', 'cấp', 'tiểu', 'trung', 'lớp', 'học'), n(c)),
  },
  {
    id: 'CTX-NG-PERSON-REFERENCE',
    terms: ['ng'],
    spoken: 'người',
    category: 'TEENCODE',
    caseMode: 'lower',
    ttsOnly: true,
    when: (c) => (p(c)==='con' && has(set('này','ấy','đó','kia'),n(c))) ||
      (p(c)==='đúng' && /(?:^|[^\p{L}])(?:gặp|chọn|tìm|tin|yêu|stan)\s+đúng\s*$/iu
        .test(c.text.slice(Math.max(0,c.token.start-32),c.token.start))),
  },
  {
    id: 'CTX-NG-PERSON',
    terms: ['ng'],
    spoken: 'người',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      has(
        set(
          'toàn',
          'nhiều',
          'ít',
          'mấy',
          'vài',
          'các',
          'những',
          'mọi',
          'một',
          'hai',
          'ba',
          'bao',
          'nhiêu',
          'cả',
        ),
        p(c),
      ) || has(set('ta', 'nhà', 'ngoài', 'khác', 'lạ', 'thân', 'yêu'), n(c)),
  },
  {
    id: 'CTX-MK-PASSWORD',
    terms: ['mk'],
    spoken: 'mật khẩu',
    category: 'ABBREVIATION',
    caseMode: 'lower',
    when: (c) =>
      has(set('nhập', 'đổi', 'quên', 'lấy', 'tạo', 'đặt', 'reset', 'sai', 'lộ', 'mất'), p(c)),
    note: 'mk as pronoun (mình) is never expanded; only the password reading has evidence rules.',
  },
  // ---------- Context-sensitive: single letters ----------
  {
    id: 'CTX-B-VOCATIVE',
    terms: ['b'],
    spoken: 'bạn',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) => !gluedPunct(c) && has(set('ơi', 'oi'), n(c)),
  },
  {
    id: 'CTX-OI-VOCATIVE',
    terms: ['oi'],
    spoken: 'ơi',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      has(set('b', 'bạn', 'mn', 'mng', 'anh', 'chị', 'em', 'cô', 'chú', 'bác', 'cậu', 'ông', 'bà'), p(c)),
  },
  {
    id: 'CTX-V-VAY',
    terms: ['v'],
    spoken: 'vậy',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      !gluedPunct(c) &&
      !LETTER_BLOCK_PREV.has(p(c)) &&
      (has(set('á', 'ạ', 'nè', 'nha', 'nhé', 'thì', 'luôn', 'hả', 'chứ', 'trời'), n(c)) ||
        (has(set('sao', 'thế', 'như', 'làm', 'nói'), p(c)) &&
          (!c.nextSameClause || has(set('á', 'nè', 'nha', 'hả'), n(c))))),
  },
  {
    id: 'CTX-R-ROI',
    terms: ['r'],
    spoken: 'rồi',
    category: 'TEENCODE',
    caseMode: 'lower',
    when: (c) =>
      !!c.prevSameClause &&
      !gluedPunct(c) &&
      !LETTER_BLOCK_PREV.has(p(c)) &&
      (!c.nextSameClause ||
        has(set('thì', 'nên', 'mà', 'á', 'ạ', 'nha', 'nhé', 'đó', 'đấy', 'nè'), n(c))),
  },
  // ── TTS-only phonetic pronunciation overrides (display/subtitle text unchanged) ──
  {
    id: 'TTS-IELTS',
    terms: ['ielts'],
    spoken: 'eye elts',
    category: 'TTS_PHONETIC',
    caseMode: 'any',
    ttsOnly: true,
    note: 'vig2p phonemizes raw IELTS as /iːlts/ ("i ót"); "eye elts" yields /ˈaɪ ˈɛlts/ verified on Kokoro my_yen WAV.',
  },
  {
    id: 'TTS-BA',
    terms: ['BA'],
    spoken: 'bi ây',
    category: 'TTS_PHONETIC',
    caseMode: 'exact',
    ttsOnly: true,
    note: 'Prevents uppercase BA (Business Analyst / Bachelor of Arts) from being read as Vietnamese "ba".',
  },
  {
    id: 'TTS-UK',
    terms: ['uk'],
    spoken: 'UK',
    category: 'TTS_PHONETIC',
    caseMode: 'lower',
    ttsOnly: true,
    when: (c) =>
      has(c.clauseWords, 'trường', 'học', 'ielts', 'nước', 'top', 'đầu', 'anh', 'du'),
    note: 'Uppercases "uk" to "UK" in TTS mode so vig2p yields /jˌuːkˈeɪ/ instead of Vietnamese syllables.',
  },
  {
    id: 'TTS-XH',
    terms: ['xh'],
    spoken: 'xã hội',
    category: 'ABBREVIATION',
    caseMode: 'any',
    ttsOnly: true,
  },
  {
    id: 'TTS-LUN',
    terms: ['lun'],
    spoken: 'luôn',
    category: 'TEENCODE',
    caseMode: 'lower',
    ttsOnly: true,
  },
  {
    id: 'TTS-GS',
    terms: ['GS'],
    spoken: 'giáo sư',
    category: 'ABBREVIATION',
    caseMode: 'exact',
    ttsOnly: true,
  },
  {
    id: 'TTS-TT-PRESIDENT',
    terms: ['TT'],
    spoken: 'Tổng thống',
    category: 'ABBREVIATION',
    caseMode: 'exact',
    ttsOnly: true,
    when: (c) => has(c.clauseWords, 'mẽo', 'mỹ', 'phát', 'biểu', 'thông', 'dịch', 'cam'),
  },
  {
    id: 'CTX-TA-ENGLISH',
    terms: ['TA'],
    spoken: 'tiếng Anh',
    category: 'ABBREVIATION',
    caseMode: 'exact',
    ttsOnly: true,
    when: (c) =>
      has(
        c.clauseWords,
        'giáo',
        'dạy',
        'học',
        'ielts',
        'ngoại',
        'ngữ',
        'môn',
        'thi',
        'nói',
      ),
    note: 'Expands uppercase TA to "tiếng Anh" only in language/education clauses.',
  },
];
function nextAfter(c: RuleContext): string {
  const m = c.text
    .slice(c.nextSameClause!.end)
    .match(/^[^\p{L}\p{N}]*([\p{L}\p{N}]+)/u);
  return (m?.[1] ?? '').toLocaleLowerCase('vi');
}
/** Multi-word phrases, longest first. Separators may be spaces or dots (TP.HCM). */
export const SPEECH_PHRASES: PhraseRule[] = [
  {
    id: 'PHRASE-TP-HCM',
    words: ['tp', 'hcm'],
    spoken: 'Thành phố Hồ Chí Minh',
    category: 'PLACE',
  },
  {
    id: 'PHRASE-TP-HN',
    words: ['tp', 'hn'],
    spoken: 'thành phố Hà Nội',
    category: 'PLACE',
  },
  {
    id: 'PHRASE-VAN-VAN',
    words: ['v', 'v'],
    spoken: 'vân vân',
    category: 'ABBREVIATION',
  },
];
/** Social register kept as written (Kokoro already reads these naturally). */
export const PRESERVED_STYLE_TERMS = new Set([
  'okela',
  'ok',
  'oke',
  'toxic',
  'flex',
  'drama',
  'hông',
  'hong',
  'thui',
  'rùi',
  'iu',
  'huhu',
  'hụ',
  'nha',
  'nè',
  'á',
  'ạ',
  'ơi',
  'ý',
  'sốp',
  'fresher',
  'toeic',
  'part',
  'time',
  'job',
  'project',
  'combat',
  'combo',
  'stress',
  'deadline',
  'anything',
  'vl',
  'vcl',
  'vkl',
  'clm',
  'cmn',
  'đcđ',
  'đéo',
  'đách',
  'vãi',
]);
/** Tokens that are intentionally kept but reported for human review when unresolved. */
export const AMBIGUOUS_REASONS: Record<string, string> = {
  trl: 'Possible "trả lời" without sufficient context',
  mtr: 'Possible "môi trường" without sufficient context',
  nhg: 'Possible "nhưng" without sufficient context',
  gth: 'Possible "giới thiệu" without sufficient context',
  lquan: 'Possible "liên quan" without sufficient context',
  trtiep: 'Possible "trực tiếp" without sufficient context',
  vs: 'Possible "với" or comparison (versus) without sufficient context',
  t: 'Pronoun (tôi/tao/tớ) – never replaced without certainty',
  b: 'Pronoun/abbreviation (bạn) without vocative evidence',
  c: 'Pronoun (chị) – never replaced without certainty',
  e: 'Pronoun (em) – never replaced without certainty',
  v: 'Possible "vậy" without sufficient evidence',
  k: 'Possible "không" or a number/unit suffix without sufficient evidence',
  r: 'Possible "rồi" without sufficient evidence',
  bh: 'bảo hiểm / bao giờ / bây giờ – insufficient context',
  bt: 'biết / bình thường / bài tập – insufficient context',
  mk: 'mình / mật khẩu – pronoun kept',
  kh: 'không / khách hàng / kế hoạch – insufficient context',
  neu: 'NEU (university) vs nếu (missing diacritics) – ambiguous lowercase',
  kn: 'kinh nghiệm / kỹ năng – insufficient context',
  cv: 'công việc / CV (resume) – insufficient context',
  hs: 'hồ sơ / học sinh – insufficient context',
  nv: 'nhân viên / nhân vật – insufficient context',
  nh: 'nhưng / nhiều – insufficient context',
  bn: 'bao nhiêu / bạn – insufficient context',
  đt: 'điện thoại / đội tuyển / đầu tư – insufficient context',
  pv: 'phỏng vấn / photovoltaic – insufficient context',
  hn: 'Hà Nội / hôm nay – insufficient place context',
  vp: 'văn phòng – no workplace context',
  đh: 'đại học – no education context',
  cđ: 'cao đẳng – no education context',
  sv: 'sinh viên – no education context',
  trg: 'trong / trường – insufficient context',
  ng: 'người / nguyên – insufficient context',
  đcđ: 'Expressive slang kept unchanged for the narrator',
  clm: 'Expressive slang kept unchanged for the narrator',
  cmn: 'Expressive slang kept unchanged for the narrator',
};
/** Single-letter pronoun-like terms are only reported when they act as pronouns. */
export const PRONOUN_LETTERS = new Set(['t', 'b', 'c', 'e']);

// The model receives these ASCII forms unchanged. Re-probe the registry with
// vig2p before adding a term. Ambiguous codes must be resolved at the occurrence.
export const VERBATIM_ASCII_INITIALISMS=new Set(
  'CV JD HR GPT TXT QS CS CFA GPA KPI PM QC CRM CEO ATSH EXSH FB RV MV PR PDF TV VTV HTV VND TTS'.split(' '));

export function socialReading(text:string, token:RuleToken) {
  const {start,end,lower:key,text:term}=token;
  const left=text.slice(Math.max(0,start-68),start);
  const right=text.slice(end,end+65);
  const prev=left.trimEnd().split(/\s+/u).pop()?.toLocaleLowerCase('vi')??'';
  const next=right.match(/^[ \t]+(\p{L}+)/u)?.[1]?.toLocaleLowerCase('vi')??'';
  if(/[-/&@#=+]$/u.test(left)||/^[-/&@#=+]/u.test(right)||
    /(?:^|\s)(?:mã|ký hiệu|viết tắt|biến|hạng|nhóm máu|vitamin|loại|khu|phòng|điểm|đáp án|chữ|câu|lớp|thẻ|đề|bảng|phương án|cổng|giải|hệ|nốt|phím|đường|tòa|khối|chọn|học phần)\s*$/iu.test(left))return;
  if(key==='cbi'&&
    !/(?:tên|tổ chức|cơ quan|viện|trung tâm|tập đoàn|công ty|logo|chữ|từ|gọi là|nhãn|mã số)\s*$/iu.test(left)&&
    (/^(?:kĩ|kỹ|sẵn|trước|sửa|tinh|quần|đồ|hành|thức|tiền|bài|giấy|hồ|tài|thuyết|phỏng|lên|thi|đi|xong)$/u.test(next)||
     /^(?:nên|phải|cần|đang|chưa|sẽ|đã|nhớ|lo|hãy|vừa|giúp|định|cứ)$/u.test(prev)&&
       /^(?:để|cho|vào|ra|tới|làm|xử|gặp|nộp|bắt|kết|qua|đón|thêm|tốt|chưa|rồi|xong)$/u.test(next))){
    return {reading:'chuẩn bị',id:'TTS-PREPARATION-CONTEXT'};
  }
  if(/^[tebca]$/iu.test(term)){
    if(/^[A-Z]$/u.test(term)&&!/(?:^|[.!?…:(\n]\s*)$/u.test(left))return;
    const subject=/^(?:đi|ở|đang|đã|cũng|có|chưa|cần|vẫn|thì|thấy|từng|nghĩ|nói|làm|vừa|tìm|hỏi|mới|phải|không|định|thích|muốn|lại|sẽ|lướt|mê|chọn|biết|đọc|còn|bị|thực|ấn|tuyển|ứng|xin|tính|được|nhớ|học|nên|đủ|kiếm|thử|mất|hiểu|cố|giật|giựt|nộp|vào|chỉ|sợ|gặp|hết|thật|về|bắt|ra|nghe|chạy|chán|khởi|đúng|kinh|nhận|chả|tự)$/u.test(next);
    const object=/^(?:cho|giúp|bảo|hỏi|của|với|về|theo|kêu|làm|bên|ty|trường|nhà|lớp|bàn|ngành|nói|tặng|thầy|cô|như|mà|là|lúc|tại|vì|nếu|còn|khi|do|nên|để|chỗ|gặp|và|đợt|hồi|gọi|chúng|nhưng|thì|cùng|khuyên)$/u.test(prev);
    const address=/^(?:ơi+|nè|ạ|à|nhỉ|á|nha|nhé|mà|này|thôi|coi)$/u.test(next);
    const vocative=/^(?:nha|nhé|nhỉ|nè|thôi|nghe|vậy|đó|nhá|chúc)$/u.test(prev)&&/^\s*(?:$|[.!?…])/u.test(right);
    if(!subject&&!object&&!address&&!vocative)return;
    if(key==='a'&&(!next||!/(?:^|\s)(?:em|chị|anh|tôi|mình|chú|bạn)(?!\p{L})/iu.test(text)))return;
    if(/^(?:anh|chị|em|ông|bà|bạn|chú|cô|bác|anh trai|tên)\s*$/iu.test(prev)&&/^[A-Z]$/u.test(term))return;
    if(/^(?:thèm|bổ sung|uống|thiếu|nhóm|phần|bằng|hàm|giàu|bậc|cấp|đội|bài|mục|số|gói|dãy|bảng|học|loại)$/u.test(prev))return;
    if(/^(?:mazor|major|minor|trưởng|thứ|cộng|trừ|bình|mũ|vuông|bằng|nhân|chia)$/u.test(next))return;
    return {reading:({a:'anh',b:'bạn',c:'chị',e:'em',t:'tôi'} as Record<string,string>)[key],id:'DRAFT_PRONOUN_SYNTAX'};
  }
  const clause=left.split(/[.!?;\n]/u).pop()+' '+right.split(/[.!?;\n]/u)[0];
  const role=/(?:đi làm|hồ sơ|thực tập|ứng tuyển|tuyển|kinh nghiệm|việc làm|công ty|nhân sự|đi học|nhận|chuyên ngành)/iu.test(clause);
  const school=/(?:học|dạy|sinh viên|trường|giáo dục|thi|lớp|thầy|cô giáo)/iu.test(clause);
  // Never interpret a bare programme code outside an education context.
  if(/(?:chuyên ngành|ngành|theo học|tốt nghiệp|bằng đại học|văn bằng|bằng cử nhân|với bằng|bằng ngành)\s+$/iu.test(left)){
    const reading=new Map([['KDQT','kinh doanh quốc tế'],['QTKD','quản trị kinh doanh'],
      ['TMĐT','thương mại điện tử'],['CNTT','công nghệ thông tin'],['KHMT','khoa học máy tính'],
      ['QHQT','quan hệ quốc tế']]).get(term);
    if(reading)return {reading,id:'TTS-PROGRAMME'};
  }
  // vig2p reads uppercase IT like the English pronoun. Only expand
  // the industry sense when there is direct occupational evidence.
  if(term==='IT'&&/(?:^|\s)(?:mảng|ngành|nghề|làm|dân|nhân viên|người học|phòng|bộ phận|học)\s+$/iu.test(left))
    return {reading:'công nghệ thông tin',id:'TTS-OCCUPATION'};
  const senses: Record<string,[string,boolean]>={
    hcns:['hành chính nhân sự',role||/(?:chứng chỉ|mảng|ngành|bộ phận|phòng)/iu.test(clause)],
    hc:['hành chính',/^\s*-\s*NS(?!\p{L})/u.test(right)],
    ns:['nhân sự',/HC\s*-\s*$/u.test(left)],
    ctv:['cộng tác viên',role],tts:['thực tập sinh',term==='tts'&&role],
    gs:['gia sư',term==='gs'&&(school||/^\s*\/\s*gv/u.test(right))],
    gv:['giáo viên',school||/gs\s*\/\s*$/u.test(left)],
    hb:['học bổng',school&&/^(?:xin|cày|săn|nhận|đạt|xét|giành)$/u.test(prev)],
    kn:['kinh nghiệm',/^\s+(?:làm việc|thực tế|đi làm|trong ngành)(?!\p{L})/iu.test(right)],
    tg:['thời gian',/(?:mất|tốn|dành|tiết kiệm|lãng phí)\s+$/iu.test(left)],
    th:['thôi',/^(?:vậy|yếu|thế|lên|lắm|ít|này|đó|đấy)$/u.test(prev)&&/^\s*(?:$|[.!?…])/u.test(right)],
    lm:['làm',/^(?:bài|việc|thêm|sao)$/u.test(next)],
    cv:['CV',term==='cv'&&/(?:nộp|gửi|viết|rải|sửa|lọc|sàng lọc|đọc)\s+(?:(?:bản|cái)\s+)?$/iu.test(left)],
    jd:['JD',role&&/(?:trong|ghi|đọc|gửi|xem)\s+$/iu.test(left)],
    đk:['đúng không',/^\s*(?:[?]|[.,]?\s*ạ\b)/u.test(right)&&!/(?:đăng ký|điều kiện)/iu.test(clause)],
    dx:['được',/^\s+(?:không|chưa|chứ)(?!\p{L})/u.test(right)],

  };
  if(key==='ns'&&term==='ns'&&/^\s+(?:với|rằng|bên|là|chuyện)(?!\p{L})/u.test(right)&&/^(?:nên|muốn|phải|đã|đừng|không)$/u.test(prev))return {id:'TTS-CONTEXT',reading:'nói'};
  if(!senses[key]?.[1])return;
  return {id:'TTS-CONTEXT',reading:senses[key][0]};
}
