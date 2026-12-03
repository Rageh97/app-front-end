"use client";

import { Dialog } from "@headlessui/react";
import {
  ArrowLeft, Check, ChevronDown, CircleAlert, Laptop, Mail, MailPlus,
  Search, Send, Smartphone, Sparkles, Users, X,
} from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery } from "react-query";
import AuthGuard from "@/components/Guards/AuthGuard";
import api from "@/utils/api";
import styles from "./campaigns.module.css";

const endpoint = "/api/admin/email-campaigns";
type Content = {
  template: "offer" | "news";
  language: "ar" | "en";
  subject: string;
  preheader: string;
  heading: string;
  body: string;
  buttonLabel: string;
  buttonUrl: string;
};
type Candidate = { id: number; name: string; email: string };
type Audience = { mode: "selected"; ids: number[] } | { mode: "all" };
type Count = { count: number; revision: string };
type Review = { id: string; count: number | null; revision: string | null; content: Content; audience: Audience };
type CampaignProgress = {
  id: string;
  subject: string;
  queueState: "preparing" | "ready" | "complete";
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  uncertainCount: number;
};
type CampaignStatus = { campaign: CampaignProgress | null; mailReady: boolean };

const initialContent: Content = {
  template: "offer", language: "ar", subject: "", preheader: "", heading: "", body: "",
  buttonLabel: "", buttonUrl: "",
};
const examples = {
  ar: {
    offer: { subject: "عرض خاص على اشتراكات نيكسوس", heading: "أدواتك المفضلة بسعر أفضل", body: "اكتشف عروضنا الجديدة على باقات نيكسوس واختر الباقة المناسبة لشغلك. العرض متاح لفترة محدودة.", buttonLabel: "شاهد العرض" },
    news: { subject: "اكتشف جديد نيكسوس", heading: "مساحة أكبر لأفكارك", body: "تعرّف على أحدث الأدوات والتحديثات التي أضفناها إلى نيكسوس لتسهيل شغلك اليومي.", buttonLabel: "اكتشف الجديد" },
  },
  en: {
    offer: { subject: "A special offer from Nexus", heading: "Your favorite tools, for less", body: "Explore our newest Nexus subscription offers and find the right plan for your work. Available for a limited time.", buttonLabel: "Explore the offer" },
    news: { subject: "What's new at Nexus", heading: "More room for your ideas", body: "Explore the latest tools and updates designed to make your daily work easier.", buttonLabel: "See what's new" },
  },
};
const issues: Record<string, string> = {
  invalid_content: "اكتب موضوع الرسالة وعنوانها ونصّها، وأكمل نص الزر والرابط لو هتضيف زر.",
  invalid_link: "اكتب رابطًا كاملًا يبدأ بـ https:// أو http://.",
  audience_changed: "قائمة المستلمين اتغيرت. راجع العدد وحدّد الإرسال مرة تانية.",
  invalid_audience: "راجع قائمة المستلمين المختارين.",
  mail_unavailable: "إعدادات الإرسال عبر البريد غير متاحة حاليًا.",
};
const number = new Intl.NumberFormat("ar-EG");

function errorText(error: unknown) {
  const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code;
  return issues[code ?? ""] ?? "حصلت مشكلة أثناء تنفيذ الطلب. حاول مرة تانية.";
}

function useDebounced<T,>(value: T, delay: number) {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setCurrent(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return current;
}

function CampaignStudio() {
  const [mobilePreview, setMobilePreview] = useState(false);
  const [content, setContent] = useState<Content>(initialContent);
  const [mode, setMode] = useState<Audience["mode"]>("selected");
  const [selected, setSelected] = useState<Candidate[]>([]);
  const [search, setSearch] = useState("");
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [pending, setPending] = useState<"review" | "send" | null>(null);
  const [notice, setNotice] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const result = useRef<HTMLElement>(null);
  const delayedContent = useDebounced(content, 320);
  const delayedSearch = useDebounced(search.trim(), 250);
  const sample = examples[content.language][content.template];
  const audience: Audience = mode === "all" ? { mode } : { mode, ids: selected.map(({ id }) => id) };
  const audienceKey = mode === "all" ? "all" : selected.map(({ id }) => id).join(",");
  const selectedIds = new Set(selected.map(({ id }) => id));

  const status = useQuery(["email-campaign-status", campaignId], async ({ signal }) => (
    await api.get<CampaignStatus>(campaignId ? `${endpoint}/status/${campaignId}` : endpoint, { signal })
  ).data, {
    refetchInterval: (data) => {
      if (data?.campaign) return data.campaign.queueState === "complete" ? false : 5000;
      return campaignId ? 5000 : false;
    },
    retry: false,
  });
  const campaign = status.data?.campaign;
  const campaignRunning = campaign ? campaign.queueState !== "complete" : Boolean(campaignId);
  const mailReady = status.data?.mailReady === true;
  const hasUnsent = Boolean(campaign?.failedCount || campaign?.uncertainCount);

  useEffect(() => {
    if (campaignId) result.current?.scrollIntoView({ block: "nearest" });
  }, [campaignId]);

  const counted = useQuery(["email-campaign-audience", audienceKey], async ({ signal }) => (
    await api.post<Count>(`${endpoint}/audience`, audience, { signal })
  ).data, { enabled: mode === "selected" && selected.length > 0, staleTime: 10000, cacheTime: 30000, retry: false });

  const candidates = useInfiniteQuery(["email-candidates", delayedSearch], async ({ pageParam = 0, signal }) => (
    await api.get<{ items: Candidate[]; next: number | null }>(`${endpoint}/candidates`, {
      params: { q: delayedSearch, after: pageParam }, signal,
    })
  ).data, {
    enabled: mode === "selected",
    getNextPageParam: (last) => last.next ?? undefined,
    retry: false,
  });

  const preview = useQuery(["email-campaign-preview", delayedContent], async ({ signal }) => {
    const draft = delayedContent;
    const placeholder = examples[draft.language][draft.template];
    const showSampleButton = !draft.subject && !draft.heading && !draft.body && !draft.buttonLabel && !draft.buttonUrl;
    const display = {
      ...draft,
      subject: draft.subject || placeholder.subject,
      heading: draft.heading || placeholder.heading,
      body: draft.body || placeholder.body,
      buttonLabel: draft.buttonLabel || (showSampleButton ? placeholder.buttonLabel : ""),
      buttonUrl: draft.buttonUrl || (showSampleButton ? "https://nexustoolz.com" : ""),
    };
    return (await api.post<{ html: string }>(`${endpoint}/preview`, display, { signal })).data.html;
  }, { keepPreviousData: true, cacheTime: 0, retry: false });

  function change<K extends keyof Content>(key: K, value: Content[K]) {
    setContent((current) => ({ ...current, [key]: value }));
  }

  function toggle(candidate: Candidate) {
    if (selectedIds.has(candidate.id)) {
      setSelected((current) => current.filter(({ id }) => id !== candidate.id));
    } else if (selected.length < 500) {
      setSelected((current) => [...current, candidate]);
    }
  }

  function validForm() {
    setNotice(null);
    if (!form.current?.reportValidity()) return false;
    if (!content.subject.trim() || !content.heading.trim() || !content.body.trim() ||
        Boolean(content.buttonLabel.trim()) !== Boolean(content.buttonUrl.trim())) {
      setNotice({ tone: "error", text: issues.invalid_content });
      return false;
    }
    if (content.buttonUrl && !/^https?:\/\//i.test(content.buttonUrl.trim())) {
      setNotice({ tone: "error", text: issues.invalid_link });
      return false;
    }
    return true;
  }

  async function reviewSend(event: FormEvent) {
    event.preventDefault();
    if (pending || campaignRunning || !validForm()) return;
    if (mode === "selected" && !selected.length) {
      setNotice({ tone: "error", text: "اختار مستلم واحد على الأقل." });
      return;
    }
    if (audience.mode === "all") {
      setReview({ id: window.crypto.randomUUID(), content, audience, count: null, revision: null });
      return;
    }
    setPending("review");
    try {
      const { data } = await api.post<Count>(`${endpoint}/audience`, audience);
      if (!data.count) {
        setNotice({ tone: "error", text: "مفيش مستلمين متاحين للإرسال ضمن الاختيار ده." });
        return;
      }
      setReview({ ...data, content, audience, id: window.crypto.randomUUID() });
    } catch (error) {
      setNotice({ tone: "error", text: errorText(error) });
    } finally {
      setPending(null);
    }
  }

  async function sendCampaign() {
    if (pending || !review) return;
    setPending("send");
    setNotice(null);
    try {
      const { data } = await api.post<{ id: string }>(`${endpoint}/send`, review);
      setCampaignId(data.id);
      setReview(null);
      setContent(initialContent);
      setMode("selected");
      setSelected([]);
      setSearch("");
    } catch (error) {
      const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code;
      if (code === "audience_changed") {
        setReview(null);
        void counted.refetch();
      }
      setNotice({ tone: "error", text: errorText(error) });
    } finally {
      setPending(null);
    }
  }

  const count = selected.length ? counted.data?.count : 0;
  const candidateItems = candidates.data?.pages.flatMap((page) => page.items) ?? [];
  const closeReview = () => {
    if (pending !== "send") setReview(null);
  };

  return (
    <section className={styles.studio} data-mobile-preview={mobilePreview} dir="rtl" aria-labelledby="email-campaign-title">
      <header className={styles.hero}>
        <div>
          <h1 id="email-campaign-title">حملات البريد</h1>
          <p>أرسل عروض نيكسوس وأخباره للمستخدمين.</p>
        </div>
        <div className={styles.heroControls}>
          <div className={styles.connection} role="status">
            <span data-ready={mailReady} />
            {status.isLoading ? "جاري التحقق من إعدادات البريد" : status.isError ? "تعذّر التحقق من إعدادات البريد" : mailReady ? "إعدادات البريد متوفرة" : "البريد غير مهيّأ"}
          </div>
          <nav className={styles.tabs} aria-label="محرر الحملة">
            <button type="button" aria-pressed={!mobilePreview} onClick={() => setMobilePreview(false)}>
              <MailPlus size={17} /> محتوى الحملة
            </button>
            <button type="button" aria-pressed={mobilePreview} onClick={() => setMobilePreview(true)}>
              <Sparkles size={17} /> المعاينة
            </button>
          </nav>
        </div>
      </header>

      {notice && <p className={styles.notice} data-tone={notice.tone} role={notice.tone === "error" ? "alert" : "status"}>{notice.text}</p>}

      {(campaign || campaignId) && (
        <section ref={result} className={`${styles.card} ${styles.outcome}`} aria-labelledby="outcome-title">
          <div className={styles.cardTitle}>
            <span className={styles.sectionIcon} data-warning={!campaignRunning && hasUnsent}>
              {campaignRunning ? <Send size={18} /> : hasUnsent ? <CircleAlert size={18} /> : <Check size={18} />}
            </span>
            <div>
              <h2 id="outcome-title">نتيجة الإرسال</h2>
              {campaign && <p dir="auto">{campaign.subject}</p>}
            </div>
            {campaign && <strong className={styles.resultStatus} role="status">
              {campaign.queueState === "preparing" ? "جاري تجهيز المستلمين" : campaignRunning ? "جاري الإرسال" : "انتهى الإرسال"}
            </strong>}
          </div>
          {status.isError && <button type="button" className={styles.secondary} onClick={() => void status.refetch()}>تحديث النتيجة</button>}
          {!campaign && !status.isError && <p role="status">جاري تحميل نتيجة الحملة…</p>}
          {campaign?.queueState === "preparing" && (
            <p className={styles.hint}>جاري تجهيز قائمة المستلمين. هيظهر العدد بعد اكتمال التجهيز.</p>
          )}
          {campaign && campaign.queueState !== "preparing" && (
            campaign.totalRecipients > 0 ? <dl className={styles.totals}>
              <div data-outcome="success"><dt>نجح الإرسال</dt><dd title="قبلها خادم البريد">{number.format(campaign.sentCount)}</dd></div>
              <div data-outcome="failed"><dt>لم يُرسل</dt><dd>{number.format(campaign.failedCount)}</dd></div>
              {campaignRunning && <div><dt>قيد الإرسال</dt><dd>{number.format(campaign.totalRecipients - campaign.sentCount - campaign.failedCount - campaign.uncertainCount)}</dd></div>}
              {campaign.uncertainCount > 0 && <div><dt>نتيجة غير مؤكدة</dt><dd>{number.format(campaign.uncertainCount)}</dd></div>}
            </dl> : <p className={styles.hint}>مفيش عناوين بريد صالحة للإرسال.</p>
          )}
        </section>
      )}

      <div className={styles.workspace}>
          <form ref={form} onSubmit={reviewSend} className={styles.form}>
            <section className={styles.card} aria-labelledby="audience-title">
              <div className={styles.cardTitle}>
                <span className={styles.sectionIcon}><Users size={19} /></span>
                <h2 id="audience-title">المستلمون</h2>
                {mode === "selected" && <span className={styles.counter}>{count === undefined ? "—" : number.format(count)} مستلم</span>}
              </div>
              <fieldset className={styles.choices} aria-label="نطاق الإرسال">
                <label data-active={mode === "selected"}>
                  <input type="radio" name="audience" checked={mode === "selected"} onChange={() => setMode("selected")} />
                  <strong>اختيار مستخدمين</strong>
                </label>
                <label data-active={mode === "all"}>
                  <input type="radio" name="audience" checked={mode === "all"} onChange={() => setMode("all")} />
                  <strong>كل المستخدمين</strong>
                </label>
              </fieldset>

              {mode === "selected" && (
                <>
                  <div className={styles.search}>
                    <Search size={17} aria-hidden="true" />
                    <input aria-label="البحث عن مستخدم" placeholder="ابحث بالاسم أو البريد" value={search} maxLength={120} onChange={(event) => setSearch(event.target.value)} />
                  </div>
                  {!!selected.length && <div className={styles.chips} aria-label="المستخدمون المختارون">
                    {selected.map((candidate) => (
                      <button key={candidate.id} type="button" onClick={() => toggle(candidate)} aria-label={`إزالة ${candidate.name || candidate.email}`}>
                        {candidate.name || candidate.email}<X size={13} />
                      </button>
                    ))}
                  </div>}
                  <div className={styles.candidates} aria-label="نتائج البحث">
                    {candidateItems.map((candidate) => (
                      <label key={candidate.id} className={styles.candidate}>
                        <input type="checkbox" checked={selectedIds.has(candidate.id)} disabled={selected.length >= 500 && !selectedIds.has(candidate.id)} onChange={() => toggle(candidate)} />
                        <span><strong>{candidate.name || candidate.email}</strong><small dir="ltr">{candidate.email}</small></span>
                      </label>
                    ))}
                    {candidates.isLoading && <p>جاري تحميل المستخدمين…</p>}
                    {candidates.isError && <button type="button" className={styles.secondary} onClick={() => void candidates.refetch()}>إعادة تحميل المستخدمين</button>}
                    {candidates.isSuccess && !candidateItems.length && <p>مفيش مستخدمين مطابقين للبحث.</p>}
                    {candidates.hasNextPage && <button className={styles.more} type="button" disabled={candidates.isFetchingNextPage} onClick={() => void candidates.fetchNextPage()}>
                      {candidates.isFetchingNextPage ? "جاري التحميل…" : "عرض المزيد"}<ChevronDown size={15} />
                    </button>}
                  </div>
                </>
              )}
              {counted.isError && <p className={styles.hint}>تعذّر تحميل العدد. هنعيد التحقق عند المراجعة.</p>}
            </section>

            <section className={styles.card} aria-labelledby="content-title">
              <div className={styles.cardTitle}>
                <span className={styles.sectionIcon}><Mail size={19} /></span>
                <h2 id="content-title">محتوى الرسالة</h2>
              </div>
              <div className={styles.fields}>
                <label>القالب<select value={content.template} onChange={(event) => change("template", event.target.value as Content["template"])}>
                  <option value="offer">عرض خاص</option><option value="news">خبر أو تحديث</option>
                </select></label>
                <label>لغة الرسالة<select value={content.language} onChange={(event) => change("language", event.target.value as Content["language"])}>
                  <option value="ar">العربية</option><option value="en">English</option>
                </select></label>
                <label className={styles.wide}>موضوع البريد
                  <input required dir="auto" maxLength={150} value={content.subject} placeholder={sample.subject} onChange={(event) => change("subject", event.target.value)} />
                </label>
                <label className={styles.wide}><span>النص بجوار الموضوع <small>اختياري</small></span>
                  <input dir="auto" maxLength={180} value={content.preheader} placeholder="جملة قصيرة تظهر في صندوق الوارد" onChange={(event) => change("preheader", event.target.value)} />
                </label>
                <label className={styles.wide}>عنوان الرسالة
                  <input required dir="auto" maxLength={150} value={content.heading} placeholder={sample.heading} onChange={(event) => change("heading", event.target.value)} />
                </label>
                <label className={styles.wide}>نص الرسالة
                  <textarea required dir="auto" rows={5} maxLength={5000} value={content.body} placeholder={sample.body} onChange={(event) => change("body", event.target.value)} />
                </label>
                <label><span>نص الزر <small>اختياري</small></span>
                  <input dir="auto" maxLength={60} value={content.buttonLabel} placeholder={sample.buttonLabel} onChange={(event) => change("buttonLabel", event.target.value)} />
                </label>
                <label><span>رابط الزر <small>اختياري</small></span>
                  <input type="url" dir="ltr" maxLength={2048} value={content.buttonUrl} placeholder="https://…" onChange={(event) => change("buttonUrl", event.target.value)} />
                </label>
              </div>
            </section>
            <div className={styles.actions}>
              <button type="submit" className={styles.primary} disabled={!mailReady || !!pending || campaignRunning}>{pending === "review" ? "جاري المراجعة…" : "مراجعة وإرسال"}<ArrowLeft size={17} /></button>
            </div>
          </form>

          <section className={`${styles.card} ${styles.preview}`} aria-labelledby="preview-title">
            <div className={styles.cardTitle}>
              <span className={styles.sectionIcon}><Sparkles size={19} /></span>
              <h2 id="preview-title">معاينة البريد</h2>
              <div className={styles.device} aria-label="حجم المعاينة">
                <button type="button" aria-pressed={device === "desktop"} aria-label="معاينة الكمبيوتر" title="كمبيوتر" onClick={() => setDevice("desktop")}><Laptop size={17} /></button>
                <button type="button" aria-pressed={device === "mobile"} aria-label="معاينة الموبايل" title="موبايل" onClick={() => setDevice("mobile")}><Smartphone size={17} /></button>
              </div>
            </div>
            <div className={styles.inbox}>
              <div className={styles.inboxHeader}>
                <img className={styles.senderLogo} src="/images/logoN.png" width={68} height={28} alt="Nexus Toolz" />
                <div><p dir="auto">{content.subject || sample.subject}</p>{content.preheader && <small dir="auto">{content.preheader}</small>}</div>
              </div>
              <div className={styles.previewCanvas} data-device={device}>
                {preview.data
                  ? <iframe sandbox="" title="معاينة قالب البريد" srcDoc={preview.data} />
                  : <p role="status">{preview.isError ? "تعذّر تحميل المعاينة." : "جاري تجهيز المعاينة…"}</p>}
              </div>
            </div>
            {(!content.subject || !content.heading || !content.body) && <p className={styles.hint}>بيظهر نص تجريبي لحد ما تكمّل الحقول.</p>}
          </section>
        </div>


      <Dialog open={!!review} onClose={closeReview} className={styles.dialog} dir="rtl">
        <div className={styles.backdrop} aria-hidden="true" />
        <div className={styles.dialogWrap}>
          <Dialog.Panel className={styles.dialogPanel}>
            <span className={styles.sectionIcon}><Send size={20} /></span>
            <Dialog.Title>تأكيد إرسال الحملة</Dialog.Title>
            <Dialog.Description>
              هتتبعت «{review?.content.subject}» إلى {review?.audience.mode === "all" ? "كل المستخدمين" : `${number.format(review?.count ?? 0)} مستلم`}.
            </Dialog.Description>
            {notice?.tone === "error" && <p className={styles.notice} data-tone="error" role="alert">{notice.text}</p>}
            <div className={styles.dialogActions}>
              <button type="button" className={styles.secondary} onClick={closeReview} disabled={pending === "send"}>رجوع</button>
              <button type="button" className={styles.primary} onClick={sendCampaign} disabled={pending === "send"}><Check size={17} />{pending === "send" ? "جاري التأكيد…" : "تأكيد الإرسال"}</button>
            </div>
          </Dialog.Panel>
        </div>
      </Dialog>
    </section>
  );
}

export default function EmailCampaignsPage() {
  return <AuthGuard requireAdmin><CampaignStudio /></AuthGuard>;
}
