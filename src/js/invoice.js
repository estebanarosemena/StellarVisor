/* StellarVisor · electronic invoices: UBL 2.1 (Invoice and CreditNote, with XRechnung, Peppol BIS and EN 16931 named
   when the file says so), UN/CEFACT CII (ZUGFeRD 2 and Factur-X; ZUGFeRD 1's CrossIndustryDocument too), Spain's
   Facturae 3.2 (.xml, and .xsig as it is signed) and Mexico's CFDI 3.3 and 4.0. Each one is read into the same
   invoice (parties, lines, allowances and charges, taxes, totals, payment) and every sum the file states is CHECKED
   against the amounts it is made of: a line's quantity by its price, the lines' total, each tax by its base and rate,
   the totals and what is due. A sum that doesn't add up is said plainly, with what was expected.
   An .xml file opens in the JSON and data viewer; when its root is one of these, js/app.js shows it as an invoice with a
   button to its XML (the code view) and back. An .xsig opens here (kind 'invoice'). Read only: an invoice is a legal
   document and, signed, changing a byte would break its signature. The readers are pure (tools/test.mjs). */
'use strict';
(() => {
const R = window.R = window.R || {};
const t = (s, v) => R.t(s, v);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const X = () => R.oxml;
const num = s => { if (s == null) return null; const v = String(s).trim().replace(/\s/g, ''); if (!v || !/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(v)) return null; return +v; };
/* an amount rounded to a number of decimals (the nudge keeps 1.005 from becoming 1.00) */
const round = (n, dp = 2) => { const k = 10 ** dp; return Math.round((n + Math.sign(n) * 1e-9) * k) / k; };
/* the decimals a currency's amounts have (yen 0, euro 2, Kuwaiti dinar 3), from the system's own currency data and
   kept; a missing or unknown code: 2. The checks round to them and allow half of one (or a little over one) of them */
const DIGITS = new Map();
function digitsOf(cur) {
  const c = String(cur || '').trim().toUpperCase();
  let d = DIGITS.get(c);
  if (d == null) {
    d = 2;
    if (/^[A-Z]{3}$/.test(c)) { try { d = new Intl.NumberFormat('en-US', { style: 'currency', currency: c }).resolvedOptions().maximumFractionDigits; } catch { /* not a currency the system knows */ } }
    DIGITS.set(c, d);
  }
  return d;
}
const sum = a => a.reduce((s, x) => s + (x || 0), 0);

/* ---------- which standard: the root element's local name (and, for UBL and CII, what the file says it follows) ---------- */
const ROOTS = /^(Invoice|CreditNote|CrossIndustryInvoice|CrossIndustryDocument|Facturae|Comprobante)$/;
/* a quick look at the start of the text, before reading the whole file */
function sniff(text) {
  const head = String(text).slice(0, 8192).replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/g, '');
  const m = /<(?:[\w.-]+:)?([\w.-]+)[\s>/]/.exec(head);
  return !!(m && ROOTS.test(m[1]));
}

/* ---------- helpers on the tree ---------- */
const kid = (el, n) => X().kid(el, n), kids = (el, n) => X().kids(el, n), path = (el, p) => X().path(el, p), val = (el, p) => X().val(el, p);
const attr = (el, n) => X().attr(el, n);
/* an attribute whatever its case (CFDI 3.2 wrote them in lower camel case: subTotal, total) */
const A = (el, n) => { if (!el) return null; const v = attr(el, n); if (v != null) return v; const l = n.toLowerCase(); for (const k in el.a) if (k.toLowerCase() === l) return el.a[k]; return null; };
const nval = (el, p) => num(val(el, p));
/* the first path that is there, of several (ZUGFeRD 1 and CII D16B name the same things differently) */
const pick = (el, ...ps) => { for (const p of ps) { const x = path(el, p); if (x) return x; } return null; };
const pval = (el, ...ps) => val(pick(el, ...ps));
const pnum = (el, ...ps) => num(pval(el, ...ps));
/* a date as the file writes it (2024-03-12, 20240312, 2024-03-12T10:00:00) -> "2024-03-12" (shown in the reader's way later) */
const isoDay = s => { const m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(String(s || '').trim()); return m ? `${m[1]}-${m[2]}-${m[3]}` : (s || ''); };

/* ---------- UBL 2.1 ---------- */
const UBL_TYPE = { 380: 'invoice', 381: 'credit', 383: 'debit', 384: 'corrected', 386: 'prepayment', 389: 'self', 326: 'partial', 751: 'invoice' };
function ublParty(p) {
  if (!p) return null;
  const adr = kid(p, 'PostalAddress');
  const lines = adr ? [[val(adr, 'StreetName'), val(adr, 'AdditionalStreetName')].filter(Boolean).join(', '), val(adr, 'AddressLine/Line'), [val(adr, 'PostalZone'), val(adr, 'CityName')].filter(Boolean).join(' '), val(adr, 'CountrySubentity'), val(adr, 'Country/IdentificationCode')].filter(Boolean) : [];
  const taxIds = kids(p, 'PartyTaxScheme').map(s => val(s, 'CompanyID')).filter(Boolean);
  const legal = kid(p, 'PartyLegalEntity');
  return {
    name: val(legal, 'RegistrationName') || val(p, 'PartyName/Name') || '', trade: val(p, 'PartyName/Name'),
    taxId: taxIds[0] || '', regId: val(legal, 'CompanyID') || val(p, 'PartyIdentification/ID'), lines,
    email: val(p, 'Contact/ElectronicMail'), phone: val(p, 'Contact/Telephone'), contact: val(p, 'Contact/Name'), endpoint: val(p, 'EndpointID'),
  };
}
function ublAdj(ac) {
  const charge = /^true$/i.test(val(ac, 'ChargeIndicator'));
  return { charge, amount: nval(ac, 'Amount') ?? 0, reason: val(ac, 'AllowanceChargeReason') || val(ac, 'AllowanceChargeReasonCode'), cat: val(ac, 'TaxCategory/ID'), rate: nval(ac, 'TaxCategory/Percent') };
}
function ubl(root) {
  const credit = X().ln(root) === 'CreditNote';
  const cust = val(root, 'CustomizationID'), prof = val(root, 'ProfileID');
  const label = /xrechnung/i.test(cust) ? 'XRechnung' : /peppol/i.test(cust + prof) ? 'Peppol BIS' : /en16931/i.test(cust) ? 'EN 16931' : '';
  const cur = val(root, 'DocumentCurrencyCode');
  const typeCode = val(root, credit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode');
  const inv = {
    std: 'UBL', label: `UBL ${val(root, 'UBLVersionID') || '2.1'}${label ? ` · ${label}` : ''}`, kind: credit ? 'credit' : UBL_TYPE[typeCode] || 'invoice',
    number: val(root, 'ID'), issue: isoDay(val(root, 'IssueDate')), due: isoDay(val(root, 'DueDate') || val(root, 'PaymentMeans/PaymentDueDate')), currency: cur,
    seller: ublParty(path(root, 'AccountingSupplierParty/Party')), buyer: ublParty(path(root, 'AccountingCustomerParty/Party')),
    refs: [], notes: kids(root, 'Note').map(n => val(n)).filter(Boolean), lines: [], adj: kids(root, 'AllowanceCharge').map(ublAdj), taxes: [], totals: {}, pay: {},
  };
  const ref = (label, v) => { if (v) inv.refs.push([label, v]); };
  ref('buyer', val(root, 'BuyerReference')); ref('order', val(root, 'OrderReference/ID')); ref('contract', val(root, 'ContractDocumentReference/ID'));
  ref('project', val(root, 'ProjectReference/ID')); ref('previous', val(root, 'BillingReference/InvoiceDocumentReference/ID'));
  ref('delivery', isoDay(val(root, 'Delivery/ActualDeliveryDate'))); ref('period', [isoDay(val(root, 'InvoicePeriod/StartDate')), isoDay(val(root, 'InvoicePeriod/EndDate'))].filter(Boolean).join(' – '));
  for (const l of kids(root, credit ? 'CreditNoteLine' : 'InvoiceLine').concat(credit ? [] : kids(root, 'CreditNoteLine'))) {
    const q = kid(l, credit ? 'CreditedQuantity' : 'InvoicedQuantity') || kid(l, 'InvoicedQuantity') || kid(l, 'CreditedQuantity');
    const lac = kids(l, 'AllowanceCharge').map(ublAdj);
    inv.lines.push({
      id: val(l, 'ID'), name: val(l, 'Item/Name'), note: val(l, 'Item/Description') || val(l, 'Note'), code: val(l, 'Item/SellersItemIdentification/ID'),
      qty: num(val(q)), unit: attr(q, 'unitCode') || '', price: nval(l, 'Price/PriceAmount'), base: nval(l, 'Price/BaseQuantity') || 1,
      allow: sum(lac.filter(a => !a.charge).map(a => a.amount)), charge: sum(lac.filter(a => a.charge).map(a => a.amount)),
      net: nval(l, 'LineExtensionAmount'), cat: val(l, 'Item/ClassifiedTaxCategory/ID'), rate: nval(l, 'Item/ClassifiedTaxCategory/Percent'),
    });
  }
  /* the tax total in the document's currency (a second one may give it in the tax currency, without its parts) */
  const tts = kids(root, 'TaxTotal'), tt = tts.find(x => attr(kid(x, 'TaxAmount'), 'currencyID') === cur) || tts.find(x => kid(x, 'TaxSubtotal')) || tts[0];
  for (const s of kids(tt, 'TaxSubtotal')) {
    inv.taxes.push({ name: val(s, 'TaxCategory/TaxScheme/ID') || 'VAT', cat: val(s, 'TaxCategory/ID'), rate: nval(s, 'TaxCategory/Percent'), base: nval(s, 'TaxableAmount'), amount: nval(s, 'TaxAmount'), reason: val(s, 'TaxCategory/TaxExemptionReason') });
  }
  const m = kid(root, 'LegalMonetaryTotal') || kid(root, 'RequestedMonetaryTotal');
  inv.totals = { lines: nval(m, 'LineExtensionAmount'), allowances: nval(m, 'AllowanceTotalAmount'), charges: nval(m, 'ChargeTotalAmount'), exclusive: nval(m, 'TaxExclusiveAmount'),
    tax: nval(tt, 'TaxAmount'), inclusive: nval(m, 'TaxInclusiveAmount'), prepaid: nval(m, 'PrepaidAmount'), rounding: nval(m, 'PayableRoundingAmount'), payable: nval(m, 'PayableAmount') };
  const pm = kid(root, 'PaymentMeans');
  inv.pay = { means: val(pm, 'PaymentMeansCode'), iban: val(pm, 'PayeeFinancialAccount/ID') || val(pm, 'PaymentMandate/PayerFinancialAccount/ID'), holder: val(pm, 'PayeeFinancialAccount/Name'),
    bic: val(pm, 'PayeeFinancialAccount/FinancialInstitutionBranch/ID'), ref: val(pm, 'PaymentID'), terms: kids(root, 'PaymentTerms').map(p => val(p, 'Note')).filter(Boolean).join(' ') };
  return inv;
}

/* ---------- UN/CEFACT CII: ZUGFeRD 2 / Factur-X (CrossIndustryInvoice) and ZUGFeRD 1 (CrossIndustryDocument) ---------- */
const CII_PROFILE = [[/minimum/i, 'Minimum'], [/basicwl/i, 'Basic WL'], [/basic/i, 'Basic'], [/extended/i, 'Extended'], [/xrechnung/i, 'XRechnung'], [/comfort|en16931/i, 'EN 16931']];
function ciiParty(p) {
  if (!p) return null;
  const adr = kid(p, 'PostalTradeAddress');
  const taxIds = kids(p, 'SpecifiedTaxRegistration').map(r => val(r, 'ID')).filter(Boolean);
  return {
    name: val(p, 'Name'), trade: val(p, 'SpecifiedLegalOrganization/TradingBusinessName'), taxId: taxIds[0] || '', regId: val(p, 'SpecifiedLegalOrganization/ID') || val(p, 'ID') || val(p, 'GlobalID'),
    lines: adr ? [val(adr, 'LineOne'), val(adr, 'LineTwo'), val(adr, 'LineThree'), [val(adr, 'PostcodeCode'), val(adr, 'CityName')].filter(Boolean).join(' '), val(adr, 'CountrySubDivisionName'), val(adr, 'CountryID')].filter(Boolean) : [],
    email: val(p, 'DefinedTradeContact/EmailURIUniversalCommunication/URIID') || val(p, 'URIUniversalCommunication/URIID'), phone: val(p, 'DefinedTradeContact/TelephoneUniversalCommunication/CompleteNumber'),
    contact: val(p, 'DefinedTradeContact/PersonName'),
  };
}
const ciiDate = el => isoDay(val(el, 'DateTimeString') || val(el));
function ciiAdj(ac) {
  const charge = /^true$/i.test(val(ac, 'ChargeIndicator/Indicator') || val(ac, 'ChargeIndicator'));
  return { charge, amount: nval(ac, 'ActualAmount') ?? 0, reason: val(ac, 'Reason') || val(ac, 'ReasonCode'), cat: val(ac, 'CategoryTradeTax/CategoryCode'), rate: nval(ac, 'CategoryTradeTax/RateApplicablePercent') ?? nval(ac, 'CategoryTradeTax/ApplicablePercent') };
}
function cii(root) {
  const old = X().ln(root) === 'CrossIndustryDocument';
  const ctx = pval(root, 'ExchangedDocumentContext/GuidelineSpecifiedDocumentContextParameter/ID', 'SpecifiedExchangedDocumentContext/GuidelineSpecifiedDocumentContextParameter/ID');
  const prof = (CII_PROFILE.find(([re]) => re.test(ctx)) || [])[1] || '';
  const doc = pick(root, 'ExchangedDocument', 'HeaderExchangedDocument');
  const tx = pick(root, 'SupplyChainTradeTransaction', 'SpecifiedSupplyChainTradeTransaction');
  const agr = pick(tx, 'ApplicableHeaderTradeAgreement', 'ApplicableSupplyChainTradeAgreement');
  const del = pick(tx, 'ApplicableHeaderTradeDelivery', 'ApplicableSupplyChainTradeDelivery');
  const set = pick(tx, 'ApplicableHeaderTradeSettlement', 'ApplicableSupplyChainTradeSettlement');
  const typeCode = val(doc, 'TypeCode');
  const cur = val(set, 'InvoiceCurrencyCode');
  const inv = {
    std: 'CII', label: `${old ? 'ZUGFeRD 1' : 'CII · ZUGFeRD / Factur-X'}${prof ? ` · ${prof}` : ''}`, kind: UBL_TYPE[typeCode] || 'invoice',
    number: val(doc, 'ID'), issue: ciiDate(kid(doc, 'IssueDateTime')), due: ciiDate(path(set, 'SpecifiedTradePaymentTerms/DueDateDateTime')), currency: cur,
    seller: ciiParty(kid(agr, 'SellerTradeParty')), buyer: ciiParty(kid(agr, 'BuyerTradeParty')), refs: [],
    notes: kids(doc, 'IncludedNote').map(n => val(n, 'Content')).filter(Boolean), lines: [], adj: kids(set, 'SpecifiedTradeAllowanceCharge').map(ciiAdj), taxes: [], totals: {}, pay: {},
  };
  const ref = (label, v) => { if (v) inv.refs.push([label, v]); };
  ref('buyer', val(agr, 'BuyerReference')); ref('order', val(agr, 'BuyerOrderReferencedDocument/IssuerAssignedID')); ref('contract', val(agr, 'ContractReferencedDocument/IssuerAssignedID'));
  ref('previous', val(set, 'InvoiceReferencedDocument/IssuerAssignedID')); ref('delivery', ciiDate(path(del, 'ActualDeliverySupplyChainEvent/OccurrenceDateTime')));
  ref('period', [ciiDate(path(set, 'BillingSpecifiedPeriod/StartDateTime')), ciiDate(path(set, 'BillingSpecifiedPeriod/EndDateTime'))].filter(Boolean).join(' – '));
  for (const l of kids(tx, 'IncludedSupplyChainTradeLineItem')) {
    const la = pick(l, 'SpecifiedLineTradeAgreement', 'SpecifiedSupplyChainTradeAgreement'), ld = pick(l, 'SpecifiedLineTradeDelivery', 'SpecifiedSupplyChainTradeDelivery');
    const ls = pick(l, 'SpecifiedLineTradeSettlement', 'SpecifiedSupplyChainTradeSettlement'), q = kid(ld, 'BilledQuantity');
    const lac = kids(ls, 'SpecifiedTradeAllowanceCharge').map(ciiAdj);
    const price = kid(la, 'NetPriceProductTradePrice');
    inv.lines.push({
      id: val(l, 'AssociatedDocumentLineDocument/LineID'), name: val(l, 'SpecifiedTradeProduct/Name'), note: val(l, 'SpecifiedTradeProduct/Description') || val(l, 'AssociatedDocumentLineDocument/IncludedNote/Content'),
      code: val(l, 'SpecifiedTradeProduct/SellerAssignedID') || val(l, 'SpecifiedTradeProduct/GlobalID'),
      qty: num(val(q)), unit: attr(q, 'unitCode') || '', price: nval(price, 'ChargeAmount'), base: nval(price, 'BasisQuantity') || 1,
      allow: sum(lac.filter(a => !a.charge).map(a => a.amount)), charge: sum(lac.filter(a => a.charge).map(a => a.amount)),
      net: pnum(ls, 'SpecifiedTradeSettlementLineMonetarySummation/LineTotalAmount', 'SpecifiedTradeSettlementMonetarySummation/LineTotalAmount'),
      cat: val(ls, 'ApplicableTradeTax/CategoryCode'), rate: nval(ls, 'ApplicableTradeTax/RateApplicablePercent') ?? nval(ls, 'ApplicableTradeTax/ApplicablePercent'),
    });
  }
  for (const s of kids(set, 'ApplicableTradeTax')) inv.taxes.push({ name: val(s, 'TypeCode') || 'VAT', cat: val(s, 'CategoryCode'), rate: nval(s, 'RateApplicablePercent') ?? nval(s, 'ApplicablePercent'), base: nval(s, 'BasisAmount'), amount: nval(s, 'CalculatedAmount'), reason: val(s, 'ExemptionReason') });
  const m = pick(set, 'SpecifiedTradeSettlementHeaderMonetarySummation', 'SpecifiedTradeSettlementMonetarySummation');
  /* TaxTotalAmount may be given twice: in the invoice's currency and in the tax currency */
  const taxT = kids(m, 'TaxTotalAmount'), tax = taxT.find(x => !attr(x, 'currencyID') || attr(x, 'currencyID') === cur) || taxT[0];
  inv.totals = { lines: nval(m, 'LineTotalAmount'), allowances: nval(m, 'AllowanceTotalAmount'), charges: nval(m, 'ChargeTotalAmount'), exclusive: nval(m, 'TaxBasisTotalAmount'),
    tax: num(val(tax)), inclusive: nval(m, 'GrandTotalAmount'), prepaid: nval(m, 'TotalPrepaidAmount'), rounding: nval(m, 'RoundingAmount'), payable: nval(m, 'DuePayableAmount') };
  const pm = kid(set, 'SpecifiedTradeSettlementPaymentMeans');
  inv.pay = { means: val(pm, 'TypeCode'), iban: val(pm, 'PayeePartyCreditorFinancialAccount/IBANID') || val(pm, 'PayerPartyDebtorFinancialAccount/IBANID'), holder: val(pm, 'PayeePartyCreditorFinancialAccount/AccountName'),
    bic: val(pm, 'PayeeSpecifiedCreditorFinancialInstitution/BICID'), ref: val(set, 'PaymentReference'), terms: kids(set, 'SpecifiedTradePaymentTerms').map(p => val(p, 'Description')).filter(Boolean).join(' ') };
  return inv;
}

/* ---------- Facturae 3.2.x (Spain): a file may carry several invoices of one seller to one buyer ---------- */
const FE_TAX = { '01': 'IVA', '02': 'IPSI', '03': 'IGIC', '04': 'IRPF', '05': 'Otro', '06': 'ITPAJD', '07': 'IE', '08': 'Ra', '09': 'IGTECM', '10': 'IECDPCAC', '11': 'IIIMAB', '12': 'ICIO', '13': 'IMVDN', '14': 'IMSN', '15': 'IMGSN', '16': 'IMPN', '17': 'REIVA', '18': 'REIGIC', '19': 'REIPSI', '20': 'IPS', '21': 'RLEA', '22': 'IVPEE', '23': 'IPCNG', '24': 'IACNG', '25': 'IDEC', '26': 'ILTCAC', '27': 'IGFEI', '28': 'IRNR', '29': 'ISS' };
function feParty(p) {
  if (!p) return null;
  const le = kid(p, 'LegalEntity'), ind = kid(p, 'Individual'), who = le || ind;
  const adr = kid(who, 'AddressInSpain'), ov = kid(who, 'OverseasAddress');
  const lines = adr ? [val(adr, 'Address'), [val(adr, 'PostCode'), val(adr, 'Town')].filter(Boolean).join(' '), val(adr, 'Province'), val(adr, 'CountryCode')].filter(Boolean)
    : ov ? [val(ov, 'Address'), val(ov, 'PostCodeAndTown'), val(ov, 'Province'), val(ov, 'CountryCode')].filter(Boolean) : [];
  return {
    name: le ? val(le, 'CorporateName') : [val(ind, 'Name'), val(ind, 'FirstSurname'), val(ind, 'SecondSurname')].filter(Boolean).join(' '), trade: val(le, 'TradeName'),
    taxId: val(p, 'TaxIdentification/TaxIdentificationNumber'), regId: '', lines, email: val(who, 'ContactDetails/ElectronicMail'), phone: val(who, 'ContactDetails/Telephone'), contact: val(who, 'ContactDetails/ContactPersons'),
  };
}
/* the taxes of a line or of the invoice: one entry per tax, its equivalence surcharge (recargo de equivalencia) apart */
function feTaxes(list, withheld) {
  const out = [];
  for (const x of list) {
    const code = val(x, 'TaxTypeCode'), base = nval(x, 'TaxableBase/TotalAmount'), rate = nval(x, 'TaxRate');
    out.push({ name: FE_TAX[code] || code || 'IVA', cat: '', rate, base, amount: nval(x, 'TaxAmount/TotalAmount'), withheld });
    const re = nval(x, 'EquivalenceSurcharge');
    if (re != null && !withheld) out.push({ name: 'RE', cat: '', rate: re, base, amount: nval(x, 'EquivalenceSurchargeAmount/TotalAmount'), withheld: false, re: true });
  }
  return out;
}
function facturae(root) {
  const ver = val(root, 'FileHeader/SchemaVersion');
  const seller = feParty(path(root, 'Parties/SellerParty')), buyer = feParty(path(root, 'Parties/BuyerParty'));
  const list = kids(kid(root, 'Invoices'), 'Invoice');
  return list.map(iv => {
    const h = kid(iv, 'InvoiceHeader'), d = kid(iv, 'InvoiceIssueData'), tot = kid(iv, 'InvoiceTotals');
    const cls = val(h, 'InvoiceClass');
    const inv = {
      std: 'Facturae', label: `Facturae ${ver || '3.2'}`, kind: /^O[RC]$/.test(cls) ? 'corrected' : val(h, 'InvoiceDocumentType') === 'FA' ? 'simplified' : 'invoice',
      number: `${val(h, 'InvoiceSeriesCode')}${val(h, 'InvoiceNumber')}`, issue: isoDay(val(d, 'IssueDate')), due: '', currency: val(d, 'InvoiceCurrencyCode') || 'EUR',
      seller, buyer, refs: [], notes: [val(iv, 'AdditionalData/InvoiceAdditionalInformation')].filter(Boolean), lines: [], taxes: [], totals: {}, pay: {},
      adj: [...kids(kid(tot, 'GeneralDiscounts'), 'Discount').map(x => ({ charge: false, amount: nval(x, 'DiscountAmount') ?? 0, reason: val(x, 'DiscountReason'), rate: null })),
        ...kids(kid(tot, 'GeneralSurcharges'), 'Charge').map(x => ({ charge: true, amount: nval(x, 'ChargeAmount') ?? 0, reason: val(x, 'ChargeReason'), rate: null }))],
    };
    const ref = (label, v) => { if (v) inv.refs.push([label, v]); };
    ref('period', [isoDay(val(d, 'InvoicingPeriod/StartDate')), isoDay(val(d, 'InvoicingPeriod/EndDate'))].filter(Boolean).join(' – '));
    ref('previous', val(h, 'Corrective/InvoiceNumber')); ref('reason', val(h, 'Corrective/ReasonDescription'));
    for (const l of kids(kid(iv, 'Items'), 'InvoiceLine')) {
      const disc = kids(kid(l, 'DiscountsAndRebates'), 'Discount'), chg = kids(kid(l, 'Charges'), 'Charge');
      const tx = feTaxes(kids(kid(l, 'TaxesOutputs'), 'Tax'), false);
      inv.lines.push({
        id: val(l, 'SequenceNumber') || '', name: val(l, 'ItemDescription'), note: val(l, 'AdditionalLineItemInformation'), code: val(l, 'ArticleCode'),
        qty: nval(l, 'Quantity'), unit: val(l, 'UnitOfMeasure'), price: nval(l, 'UnitPriceWithoutTax'), base: 1, cost: nval(l, 'TotalCost'),
        allow: sum(disc.map(x => nval(x, 'DiscountAmount'))), charge: sum(chg.map(x => nval(x, 'ChargeAmount'))), net: nval(l, 'GrossAmount'),
        cat: '', rate: (tx.find(x => !x.re) || {}).rate ?? null,
      });
    }
    inv.taxes = [...feTaxes(kids(kid(iv, 'TaxesOutputs'), 'Tax'), false), ...feTaxes(kids(kid(iv, 'TaxesWithheld'), 'Tax'), true)];
    inv.totals = { lines: nval(tot, 'TotalGrossAmount'), allowances: nval(tot, 'TotalGeneralDiscounts'), charges: nval(tot, 'TotalGeneralSurcharges'), exclusive: nval(tot, 'TotalGrossAmountBeforeTaxes'),
      tax: nval(tot, 'TotalTaxOutputs'), withheld: nval(tot, 'TotalTaxesWithheld'), inclusive: nval(tot, 'InvoiceTotal'), prepaid: nval(tot, 'TotalPaymentsOnAccount'),
      subsidies: nval(tot, 'Subsidies/SubsidyAmount') ?? null, outstanding: nval(tot, 'TotalOutstandingAmount'), retained: nval(tot, 'AmountsWithheld/WithholdingAmount'),
      reimbursable: nval(tot, 'TotalReimbursableExpenses'), financial: nval(tot, 'TotalFinancialExpenses'), payable: nval(tot, 'TotalExecutableAmount') };
    const inst = kids(kid(iv, 'PaymentDetails'), 'Installment'), first = inst[0];
    inv.due = isoDay(val(first, 'InstallmentDueDate'));
    inv.pay = { means: first ? `fe:${val(first, 'PaymentMeans')}` : '', iban: val(first, 'AccountToBeCredited/IBAN') || val(first, 'AccountToBeDebited/IBAN'), bic: val(first, 'AccountToBeCredited/BIC'), holder: '', ref: val(first, 'PaymentReconciliationReference'),
      terms: inst.length > 1 ? inst.map(x => `${isoDay(val(x, 'InstallmentDueDate'))}: ${val(x, 'InstallmentAmount')}`).join(' · ') : '' };
    return inv;
  });
}

/* ---------- CFDI 3.3 and 4.0 (Mexico) ---------- */
const CFDI_TAX = { '001': 'ISR', '002': 'IVA', '003': 'IEPS' };
const CFDI_KIND = { I: 'invoice', E: 'credit', T: 'transfer', N: 'payroll', P: 'payment' };
function cfdiTaxes(el, withheld) {
  return kids(kid(el, withheld ? 'Retenciones' : 'Traslados'), withheld ? 'Retencion' : 'Traslado').map(x => {
    const factor = A(x, 'TipoFactor') || 'Tasa', q = num(A(x, 'TasaOCuota'));
    return { name: CFDI_TAX[A(x, 'Impuesto')] || A(x, 'Impuesto') || '', cat: factor, factor, quota: factor === 'Cuota' ? q : null,
      rate: factor === 'Tasa' && q != null ? Math.round(q * 1e6) / 1e4 : factor === 'Exento' ? null : null, base: num(A(x, 'Base')), amount: factor === 'Exento' ? null : num(A(x, 'Importe')), withheld };
  });
}
function cfdi(root) {
  const v = A(root, 'Version') || '';
  const em = kid(root, 'Emisor'), re = kid(root, 'Receptor');
  const party = (p, regime) => p ? { name: A(p, 'Nombre') || '', trade: '', taxId: A(p, 'Rfc') || '', regId: '', lines: [A(p, 'DomicilioFiscalReceptor') ? `CP ${A(p, 'DomicilioFiscalReceptor')}` : '', regime ? `${t('Tax regime')} ${regime}` : ''].filter(Boolean), email: '', phone: '', contact: '' } : null;
  const inv = {
    std: 'CFDI', label: `CFDI ${v}`, kind: CFDI_KIND[A(root, 'TipoDeComprobante')] || 'invoice',
    number: `${A(root, 'Serie') || ''}${A(root, 'Serie') && A(root, 'Folio') ? '-' : ''}${A(root, 'Folio') || ''}`, issue: isoDay(A(root, 'Fecha')), due: '', currency: A(root, 'Moneda') || 'MXN',
    seller: party(em, A(em, 'RegimenFiscal')), buyer: party(re, A(re, 'RegimenFiscalReceptor')), refs: [], notes: [], lines: [], adj: [], taxes: [], totals: {}, pay: {},
  };
  const ref = (label, x) => { if (x) inv.refs.push([label, x]); };
  ref('use', A(re, 'UsoCFDI')); ref('place', A(root, 'LugarExpedicion')); ref('rate', A(root, 'TipoCambio') && A(root, 'TipoCambio') !== '1' ? A(root, 'TipoCambio') : '');
  const lineTaxes = [];
  for (const c of kids(kid(root, 'Conceptos'), 'Concepto')) {
    const imp = kid(c, 'Impuestos'), tr = imp ? cfdiTaxes(imp, false) : [], rt = imp ? cfdiTaxes(imp, true) : [];
    lineTaxes.push(...tr, ...rt);
    const iva = tr.find(x => x.name === 'IVA');
    inv.lines.push({ id: A(c, 'NoIdentificacion') || '', name: A(c, 'Descripcion') || '', note: '', code: A(c, 'ClaveProdServ') || '', qty: num(A(c, 'Cantidad')), unit: A(c, 'ClaveUnidad') || A(c, 'Unidad') || '', unitName: A(c, 'Unidad') || '',
      price: num(A(c, 'ValorUnitario')), base: 1, allow: 0, charge: 0, net: num(A(c, 'Importe')), disc: num(A(c, 'Descuento')) || 0, cat: iva ? iva.factor : '', rate: iva ? iva.rate : null, taxes: [...tr, ...rt] });
  }
  const imp = kid(root, 'Impuestos');
  inv.taxes = imp ? [...cfdiTaxes(imp, false), ...cfdiTaxes(imp, true)] : [];
  /* CFDI 3.3 gave the withheld taxes without a base or a rate */
  inv.lineTaxes = lineTaxes;
  const desc = num(A(root, 'Descuento'));
  inv.totals = { lines: num(A(root, 'SubTotal')), allowances: desc, exclusive: null, tax: num(A(imp, 'TotalImpuestosTrasladados')), withheld: num(A(imp, 'TotalImpuestosRetenidos')),
    inclusive: num(A(root, 'Total')), payable: null, prepaid: null, rounding: null, charges: null };
  if (inv.lines.some(l => l.disc)) inv.adj = [{ charge: false, amount: sum(inv.lines.map(l => l.disc)), reason: t('Discounts on the lines'), rate: null, fromLines: true }];
  const tfd = X().find(kid(root, 'Complemento'), 'TimbreFiscalDigital');
  if (tfd) inv.stamp = { uuid: A(tfd, 'UUID') || '', date: A(tfd, 'FechaTimbrado') || '', pac: A(tfd, 'RfcProvCertif') || '' };
  inv.pay = { means: A(root, 'FormaPago') ? `mx:${A(root, 'FormaPago')}` : '', method: A(root, 'MetodoPago') || '', terms: A(root, 'CondicionesDePago') || '', iban: '', bic: '', holder: '', ref: '' };
  inv.local = !!X().find(kid(root, 'Complemento'), 'ImpuestosLocales');
  return inv;
}

/* ---------- reading a file: one invoice, or a Facturae batch (a list); a file that is none of these: null ---------- */
function parse(text) {
  const doc = X().parse(text), root = X().rootOf(doc);
  if (!root) return null;
  const n = X().ln(root);
  let list;
  if (n === 'Invoice' || n === 'CreditNote') list = /ubl|oasis/i.test(Object.values(root.a).join(' ')) || kid(root, 'LegalMonetaryTotal') || kid(root, 'InvoiceLine') || kid(root, 'CreditNoteLine') ? [ubl(root)] : null;
  else if (n === 'CrossIndustryInvoice' || n === 'CrossIndustryDocument') list = [cii(root)];
  else if (n === 'Facturae') list = facturae(root);
  else if (n === 'Comprobante') list = [cfdi(root)];
  if (!list || !list.length) return null;
  for (const inv of list) inv.checks = check(inv);
  /* a signed Facturae (or any XAdES-signed one): said, without claiming the signature was verified */
  const signed = !!X().find(root, 'Signature');
  return { list, signed };
}

/* ---------- the checks: what the file states against what its parts add up to ---------- */
function check(inv) {
  const out = [], T = inv.totals, cur = inv.currency;
  /* in the currency's own minor unit: a sum may be off by half of one (rounding), a line or a tax by a little over one.
     (A yen or won invoice that writes its totals with cents anyway is checked to the cents it writes.) */
  const own0 = digitsOf(cur), stated = Object.values(T).filter(v => typeof v === 'number').map(v => (String(v).split('.')[1] || '').length);
  const dp = own0 < 2 ? Math.max(own0, Math.min(2, Math.max(0, ...stated))) : own0, unit = 10 ** -dp, HALF = unit / 2, ONE = unit * 1.1, r2 = n => round(n, dp);
  const close = (a, b, tol = HALF) => Math.abs(a - b) <= tol + unit * 1e-7;
  const add = (ok, key, v, line) => out.push({ ok, key, v, line });
  /* the lines: quantity by price (per its base quantity), less its allowances and plus its charges */
  inv.lines.forEach((l, i) => {
    l.bad = false;
    if (l.qty == null || l.price == null || l.net == null) return;
    const exp = r2(l.qty * l.price / (l.base || 1) - (l.allow || 0) + (l.charge || 0));
    /* (CFDI rounds a line's amount to the decimals its price has, within a margin: a cent either way is accepted) */
    const ok = close(exp, l.net, ONE);
    if (!ok) l.bad = true;
    add(ok, 'line', { n: l.id || i + 1, exp, got: l.net, cur }, i);
  });
  const lineNets = inv.lines.map(l => l.net ?? (l.qty != null && l.price != null ? r2(l.qty * l.price / (l.base || 1) - (l.allow || 0) + (l.charge || 0)) : 0));
  const lines = r2(sum(lineNets));
  if (T.lines != null && inv.lines.length) add(close(lines, T.lines), 'lines', { exp: lines, got: T.lines, cur });
  const adjA = inv.adj.filter(a => !a.charge), adjC = inv.adj.filter(a => a.charge);
  const allow = r2(sum(adjA.map(a => a.amount))), charge = r2(sum(adjC.map(a => a.amount)));
  if (T.allowances != null && (adjA.length || T.allowances)) add(close(allow, T.allowances), 'allowances', { exp: allow, got: T.allowances, cur });
  if (T.charges != null && (adjC.length || T.charges)) add(close(charge, T.charges), 'charges', { exp: charge, got: T.charges, cur });
  const baseLines = T.lines ?? lines;
  const exclusive = r2(baseLines - (T.allowances ?? allow) + (T.charges ?? charge));
  if (T.exclusive != null) add(close(exclusive, T.exclusive), 'exclusive', { exp: exclusive, got: T.exclusive, cur });
  /* each tax: its base by its rate (a quota, CFDI's Cuota, by the base too) */
  const own = inv.taxes.filter(x => !x.withheld), held = inv.taxes.filter(x => x.withheld);
  for (const x of inv.taxes) {
    const f = x.quota != null ? x.quota : x.rate != null ? x.rate / 100 : null;
    if (f == null || x.base == null || x.amount == null) continue;
    const exp = r2(x.base * f);
    add(close(exp, x.amount, ONE), 'tax', { name: x.name, rate: x.quota != null ? R.num(x.quota, 2) : `${R.num(x.rate, x.rate % 1 ? 2 : 0)} %`, base: x.base, exp, got: x.amount, cur });
  }
  /* UBL and CII: each VAT category's base is its lines and its allowances and charges (EN 16931, BR-S-08 and the like) */
  if ((inv.std === 'UBL' || inv.std === 'CII') && inv.lines.length && own.length) {
    for (const x of own) {
      if (x.base == null || !x.cat) continue;
      const same = o => o.cat === x.cat && (x.rate == null || o.rate == null || Math.abs(o.rate - x.rate) < 1e-6);
      const exp = r2(sum(inv.lines.map((l, i) => same(l) ? lineNets[i] : 0)) - sum(adjA.filter(same).map(a => a.amount)) + sum(adjC.filter(same).map(a => a.amount)));
      add(close(exp, x.base), 'base', { name: x.name, cat: x.cat, rate: x.rate != null ? `${R.num(x.rate, x.rate % 1 ? 2 : 0)} %` : '', exp, got: x.base, cur });
    }
  }
  /* CFDI: the taxes of the concepts, added up per tax and rate, are the summary's */
  if (inv.std === 'CFDI' && inv.lineTaxes && inv.lineTaxes.length) {
    for (const x of inv.taxes) {
      if (x.amount == null) continue;
      const same = inv.lineTaxes.filter(o => o.withheld === x.withheld && o.name === x.name && o.factor === x.factor && (x.withheld && x.rate == null || o.rate === x.rate) && (o.quota ?? null) === (x.quota ?? null));
      if (!same.length) continue;
      const exp = r2(sum(same.map(o => o.amount || 0)));
      add(close(exp, x.amount, ONE), 'cfdiTax', { name: x.name, exp, got: x.amount, cur });
    }
    if (T.allowances != null) { const d = r2(sum(inv.lines.map(l => l.disc || 0))); add(close(d, T.allowances), 'cfdiDisc', { exp: d, got: T.allowances, cur }); }
  }
  const taxSum = r2(sum(own.map(x => x.amount))), heldSum = r2(sum(held.map(x => x.amount)));
  if (T.tax != null && own.length) add(close(taxSum, T.tax), 'taxTotal', { exp: taxSum, got: T.tax, cur });
  if (T.withheld != null && held.length) add(close(heldSum, T.withheld), 'heldTotal', { exp: heldSum, got: T.withheld, cur });
  /* what it comes to: the base, its taxes and less what is withheld */
  const excl = T.exclusive ?? exclusive, tax = T.tax ?? taxSum, wh = T.withheld ?? heldSum;
  const incl = r2(excl + tax - wh);
  if (T.inclusive != null) add(close(incl, T.inclusive, inv.std === 'CFDI' ? ONE : HALF), 'inclusive', { exp: incl, got: T.inclusive, cur });
  const total = T.inclusive ?? incl;
  if (inv.std === 'Facturae') {
    const outst = r2(total - (T.subsidies || 0) - (T.prepaid || 0));
    if (T.outstanding != null) add(close(outst, T.outstanding), 'outstanding', { exp: outst, got: T.outstanding, cur });
    const exe = r2((T.outstanding ?? outst) - (T.retained || 0) + (T.reimbursable || 0) + (T.financial || 0));
    if (T.payable != null) add(close(exe, T.payable), 'payable', { exp: exe, got: T.payable, cur });
  } else if (T.payable != null) {
    const pay = r2(total - (T.prepaid || 0) + (T.rounding || 0));
    add(close(pay, T.payable), 'payable', { exp: pay, got: T.payable, cur });
  }
  return out;
}

/* ---------- words ---------- */
const KIND = () => ({ invoice: t('Invoice'), credit: t('Credit note'), debit: t('Debit note'), corrected: t('Corrected invoice'), prepayment: t('Prepayment invoice'), self: t('Self-billed invoice'),
  partial: t('Partial invoice'), simplified: t('Simplified invoice'), transfer: t('Transfer document'), payroll: t('Payroll receipt'), payment: t('Payment receipt') });
const REF = () => ({ buyer: t('Buyer reference'), order: t('Order'), contract: t('Contract'), project: t('Project'), previous: t('Corrects invoice'), delivery: t('Delivered'), period: t('Period'), reason: t('Reason'), use: t('CFDI use'), place: t('Issued in (postcode)'), rate: t('Exchange rate') });
/* UN/ECE Recommendation 20 units (the usual ones); any other code is shown as it is */
const UNITS = { C62: '', H87: '', EA: '', XPP: '', HUR: 'h', DAY: 'd', WEE: 'wk', MON: 'mo', ANN: 'yr', MIN: 'min', SEC: 's', KGM: 'kg', GRM: 'g', TNE: 't', MTR: 'm', CMT: 'cm', MMT: 'mm', KMT: 'km',
  MTK: 'm²', MTQ: 'm³', LTR: 'l', MLT: 'ml', KWH: 'kWh', SET: '', LS: '', E48: '', E54: '', '01': '', '02': 'h', '03': 'kg', '04': 'g', '05': 'l' };
const unitOf = u => u in UNITS ? UNITS[u] : u;
/* UNTDID 4461 payment means; Facturae's own codes (fe:); CFDI's c_FormaPago (mx:) */
const MEANS = () => ({ 1: t('Not specified'), 10: t('Cash'), 20: t('Cheque'), 30: t('Credit transfer'), 31: t('Debit transfer'), 42: t('Bank account'), 48: t('Bank card'), 49: t('Direct debit'),
  54: t('Credit card'), 55: t('Debit card'), 57: t('Standing agreement'), 58: t('SEPA credit transfer'), 59: t('SEPA direct debit'), 68: t('Online payment'), 97: t('Clearing'), ZZZ: t('Agreed between the parties'),
  'fe:01': t('Cash'), 'fe:02': t('Direct debit'), 'fe:04': t('Credit transfer'), 'fe:05': t('Bank card'), 'fe:06': t('Cheque'), 'fe:12': t('Cheque'), 'fe:13': t('Bank card'), 'fe:17': t('Bank account'), 'fe:19': t('Bank card'),
  'mx:01': t('Cash'), 'mx:02': t('Cheque'), 'mx:03': t('Credit transfer'), 'mx:04': t('Credit card'), 'mx:28': t('Debit card'), 'mx:99': t('To be defined') });
const CAT = () => ({ S: t('Standard rate'), Z: t('Zero rated'), E: t('Exempt'), AE: t('Reverse charge'), K: t('Intra-community supply'), G: t('Export outside the EU'), O: t('Outside the scope of VAT'), L: 'IGIC', M: 'IPSI',
  Tasa: '', Cuota: t('Fixed amount'), Exento: t('Exempt') });
function checkText(c) {
  const v = c.v, m = n => esc(money(n, v.cur));
  switch (c.key) {
    case 'line': return c.ok ? t('Line {n} adds up: {amount}', { n: esc(v.n), amount: m(v.got) }) : t('Line {n}: its quantity and price make {expected}, the file says {stated}', { n: esc(v.n), expected: m(v.exp), stated: m(v.got) });
    case 'lines': return c.ok ? t('The lines add up to {amount}', { amount: m(v.got) }) : t('The lines add up to {expected}, the file says {stated}', { expected: m(v.exp), stated: m(v.got) });
    case 'allowances': return c.ok ? t('Allowances: {amount}', { amount: m(v.got) }) : t('The allowances add up to {expected}, the file says {stated}', { expected: m(v.exp), stated: m(v.got) });
    case 'charges': return c.ok ? t('Charges: {amount}', { amount: m(v.got) }) : t('The charges add up to {expected}, the file says {stated}', { expected: m(v.exp), stated: m(v.got) });
    case 'exclusive': return c.ok ? t('Total before tax: {amount}', { amount: m(v.got) }) : t('The total before tax should be {expected}, the file says {stated}', { expected: m(v.exp), stated: m(v.got) });
    case 'tax': return c.ok ? t('{tax} {rate} of {base}: {amount}', { tax: esc(v.name), rate: esc(v.rate), base: m(v.base), amount: m(v.got) }) : t('{tax} {rate} of {base} is {expected}, the file says {stated}', { tax: esc(v.name), rate: esc(v.rate), base: m(v.base), expected: m(v.exp), stated: m(v.got) });
    case 'base': return c.ok ? t('The base for {tax} {rate} matches its lines: {amount}', { tax: esc(v.name), rate: esc(v.rate || v.cat), amount: m(v.got) }) : t('The lines for {tax} {rate} add up to {expected}, its base in the file is {stated}', { tax: esc(v.name), rate: esc(v.rate || v.cat), expected: m(v.exp), stated: m(v.got) });
    case 'cfdiTax': return c.ok ? t('{tax} of the items matches the summary: {amount}', { tax: esc(v.name), amount: m(v.got) }) : t('{tax} of the items adds up to {expected}, the summary says {stated}', { tax: esc(v.name), expected: m(v.exp), stated: m(v.got) });
    case 'cfdiDisc': return c.ok ? t('Discounts: {amount}', { amount: m(v.got) }) : t('The discounts of the items add up to {expected}, the file says {stated}', { expected: m(v.exp), stated: m(v.got) });
    case 'taxTotal': return c.ok ? t('Total tax: {amount}', { amount: m(v.got) }) : t('The taxes add up to {expected}, the file says {stated}', { expected: m(v.exp), stated: m(v.got) });
    case 'heldTotal': return c.ok ? t('Total withheld: {amount}', { amount: m(v.got) }) : t('The withholdings add up to {expected}, the file says {stated}', { expected: m(v.exp), stated: m(v.got) });
    case 'inclusive': return c.ok ? t('Total with tax: {amount}', { amount: m(v.got) }) : t('The total with tax should be {expected}, the file says {stated}', { expected: m(v.exp), stated: m(v.got) });
    case 'outstanding': return c.ok ? t('Outstanding: {amount}', { amount: m(v.got) }) : t('The outstanding amount should be {expected}, the file says {stated}', { expected: m(v.exp), stated: m(v.got) });
    case 'payable': return c.ok ? t('Amount due: {amount}', { amount: m(v.got) }) : t('The amount due should be {expected}, the file says {stated}', { expected: m(v.exp), stated: m(v.got) });
    default: return '';
  }
}

/* ---------- on the sheet ---------- */
const loc = () => (R.i18n ? R.i18n.locale : 'en-US');
const ICON = n => (R.ic ? R.ic(n) : '');
const DAYF = new Map();
const day = s => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); if (!m) return esc(s || '');
  let f = DAYF.get(loc()); if (!f) DAYF.set(loc(), f = new Intl.DateTimeFormat(loc(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }));
  return esc(f.format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12))));
};
/* number formatters by language and options, kept: making one costs about a hundred times what using it does, and an
   invoice with many lines writes several numbers on each */
const fmts = new Map();
const nf = (o, key) => { const k = `${loc()}|${key}`; let f = fmts.get(k); if (!f) { f = new Intl.NumberFormat(loc(), o); fmts.set(k, f); } return f; };
/* an amount in its currency, as js/oxml.js writes it (an unknown code: the number and the code) */
function money(n, cur, digits) {
  if (n == null || !isFinite(n)) return '—';
  if (cur && /^[A-Z]{3}$/.test(cur)) { try { return nf({ style: 'currency', currency: cur, ...(digits != null ? { minimumFractionDigits: digits, maximumFractionDigits: digits } : {}) }, `c|${cur}|${digits ?? ''}`).format(n); } catch { /* not a currency the system knows */ } }
  const s = nf({ minimumFractionDigits: digits ?? 2, maximumFractionDigits: Math.max(digits ?? 2, 2) }, `n|${digits ?? ''}`).format(n);
  return cur ? `${s} ${cur}` : s;
}
const qtyText = n => n == null ? '' : nf({ maximumFractionDigits: 6 }, 'q').format(n);
const pct = n => n == null ? '' : `${nf({ maximumFractionDigits: 3 }, 'p').format(n)} %`;
/* a unit price keeps the decimals the file gives it (up to six) */
const price = (n, cur) => { if (n == null) return ''; const d = Math.min(6, Math.max(2, (String(n).split('.')[1] || '').length)); return money(n, cur, d); };
function party(p, head) {
  if (!p) return `<section class="inv-party"><h3>${head}</h3><p class="inv-faint">—</p></section>`;
  return `<section class="inv-party"><h3>${head}</h3><b>${esc(p.name || p.trade || '—')}</b>${p.trade && p.trade !== p.name ? `<span>${esc(p.trade)}</span>` : ''}
    ${p.lines.map(l => `<span>${esc(l)}</span>`).join('')}
    ${p.taxId ? `<span class="inv-id">${t('Tax ID')} <b>${esc(p.taxId)}</b></span>` : ''}${p.regId && p.regId !== p.taxId ? `<span class="inv-id">${t('Registration')} <b>${esc(p.regId)}</b></span>` : ''}
    ${p.contact ? `<span class="inv-faint">${esc(p.contact)}</span>` : ''}${p.email ? `<span class="inv-faint">${esc(p.email)}</span>` : ''}${p.phone ? `<span class="inv-faint">${esc(p.phone)}</span>` : ''}</section>`;
}
function sheet(inv, P, i) {
  const cur = inv.currency, M = n => esc(money(n, cur)), T = inv.totals;
  const bad = inv.checks.filter(c => !c.ok), K = KIND(), RF = REF(), CT = CAT();
  const banner = !inv.checks.length ? `<div class="inv-check none" role="note">${ICON('shield')}<div><b>${t('Nothing to check')}</b><p>${t("This invoice doesn't state the sums its parts should add up to.")}</p></div></div>`
    : bad.length ? `<div class="inv-check bad" role="alert">${ICON('x')}<div><b>${bad.length === 1 ? t("One sum doesn't add up") : t("{n} sums don't add up", { n: R.num(bad.length) })}</b><ul>${bad.map(c => `<li>${checkText(c)}</li>`).join('')}</ul></div></div>`
    : `<div class="inv-check ok" role="note">${ICON('check')}<div><b>${t('The sums add up')}</b><p>${inv.checks.length === 1 ? t('{n} sum checked: lines, taxes and totals.', { n: 1 }) : t('{n} sums checked: lines, taxes and totals.', { n: R.num(inv.checks.length) })}</p></div></div>`;
  const allChecks = inv.checks.length ? `<details class="inv-all"><summary>${t('Every check')}</summary><ul>${inv.checks.map(c => `<li class="${c.ok ? 'ok' : 'bad'}">${ICON(c.ok ? 'check' : 'x')}<span>${checkText(c)}</span></li>`).join('')}</ul></details>` : '';
  const showRate = inv.lines.some(l => l.rate != null);
  const rows = inv.lines.map((l, k) => `<tr${l.bad ? ' class="bad"' : ''}><td class="n">${esc(l.id || k + 1)}</td><td class="d"><b>${esc(l.name || '—')}</b>${l.note && l.note !== l.name ? `<small>${esc(l.note)}</small>` : ''}${l.code ? `<small class="inv-faint">${esc(l.code)}</small>` : ''}</td>
    <td class="r">${esc(qtyText(l.qty))}${unitOf(l.unit) ? ` <small>${esc(unitOf(l.unit))}</small>` : ''}</td><td class="r">${esc(price(l.price, cur))}${l.base && l.base !== 1 ? ` <small>/ ${esc(qtyText(l.base))}</small>` : ''}</td>
    ${showRate ? `<td class="r">${esc(pct(l.rate))}</td>` : ''}<td class="r">${(l.allow || l.disc) ? `<small class="inv-faint">−${M(l.allow || l.disc)}</small> ` : ''}${l.charge ? `<small class="inv-faint">+${M(l.charge)}</small> ` : ''}<b>${M(l.net)}</b>${l.bad ? `<span class="inv-warn" title="${esc(t("This line doesn't add up"))}" aria-label="${esc(t("This line doesn't add up"))}">${ICON('x')}</span>` : ''}</td></tr>`).join('');
  const adj = inv.adj.filter(a => !a.fromLines).map(a => `<tr><td>${a.charge ? t('Charge') : t('Allowance')}${a.reason ? ` · ${esc(a.reason)}` : ''}${a.rate != null ? ` <small>(${esc(pct(a.rate))})</small>` : ''}</td><td class="r">${a.charge ? '' : '−'}${M(a.amount)}</td></tr>`).join('');
  const taxes = inv.taxes.map(x => `<tr><td>${esc(x.name)}${x.rate != null ? ` ${esc(pct(x.rate))}` : x.quota != null ? ` ${esc(R.num(x.quota, 4))}` : ''}${x.cat && CT[x.cat] ? ` <small>${esc(CT[x.cat])}</small>` : ''}${x.withheld ? ` <small>${t('withheld')}</small>` : ''}${x.reason ? `<small class="inv-faint"> ${esc(x.reason)}</small>` : ''}</td><td class="r">${x.base != null ? M(x.base) : ''}</td><td class="r">${x.amount != null ? `${x.withheld ? '−' : ''}${M(x.amount)}` : '—'}</td></tr>`).join('');
  const tot = [
    [t('Lines'), T.lines], [t('Allowances'), T.allowances != null && T.allowances !== 0 ? -T.allowances : null], [t('Charges'), T.charges || null], [t('Total before tax'), T.exclusive],
    [t('Tax'), T.tax], [t('Withheld'), T.withheld ? -T.withheld : null], [t('Total'), T.inclusive, 'big'], [t('Paid in advance'), T.prepaid ? -T.prepaid : null], [t('Rounding'), T.rounding || null],
    [t('Outstanding'), inv.std === 'Facturae' && T.outstanding != null && T.outstanding !== T.inclusive ? T.outstanding : null], [t('Amount due'), T.payable, 'due'],
  ].filter(([, v]) => v != null).map(([k, v, c]) => `<tr${c ? ` class="${c}"` : ''}><td>${k}</td><td class="r">${M(v)}</td></tr>`).join('');
  const MS = MEANS(), pay = inv.pay || {};
  const payRows = [[t('Payment'), MS[pay.means] || (pay.means ? pay.means.replace(/^\w+:/, '') : '')], [t('Method'), pay.method === 'PUE' ? t('One payment') : pay.method === 'PPD' ? t('In instalments or deferred') : pay.method],
    ['IBAN', pay.iban && pay.iban.replace(/(.{4})(?=.)/g, '$1 ')], ['BIC', pay.bic], [t('Account holder'), pay.holder], [t('Payment reference'), pay.ref], [t('Terms'), pay.terms]].filter(([, v]) => v);
  const refs = inv.refs.map(([k, v]) => `<div><dt>${esc(RF[k] || k)}</dt><dd>${String(v).split(' – ').map(x => /^\d{4}-\d{2}-\d{2}$/.test(x) ? day(x) : esc(x)).join(' – ')}</dd></div>`).join('');
  return `<article class="inv-doc" id="inv-${i}">
    ${banner}
    <header class="inv-top" id="inv-${i}-top"><div class="inv-tt"><span class="inv-fmt">${esc(inv.label)}</span><h1>${esc(K[inv.kind] || K.invoice)}${inv.number ? ` <span>${esc(inv.number)}</span>` : ''}</h1>
      <p>${inv.issue ? t('Issued {date}', { date: day(inv.issue) }) : ''}${inv.due ? ` · ${t('Due {date}', { date: day(inv.due) })}` : ''}${cur ? ` · ${esc(cur)}` : ''}</p></div>
      ${T.payable != null || T.inclusive != null ? `<div class="inv-due"><small>${T.payable != null ? t('Amount due') : t('Total')}</small><b>${M(T.payable ?? T.inclusive)}</b></div>` : ''}</header>
    <div class="inv-parties">${party(inv.seller, t('From'))}${party(inv.buyer, t('To'))}</div>
    ${refs ? `<dl class="inv-refs">${refs}</dl>` : ''}
    <h2 id="inv-${i}-lines">${inv.lines.length === 1 ? t('{n} line', { n: 1 }) : t('{n} lines', { n: R.num(inv.lines.length) })}</h2>
    ${inv.lines.length ? `<div class="inv-tw"><table class="inv-lines"><thead><tr><th class="n">#</th><th>${t('Description')}</th><th class="r">${t('Quantity')}</th><th class="r">${t('Price')}</th>${showRate ? `<th class="r">${t('Tax')}</th>` : ''}<th class="r">${t('Amount')}</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<p class="inv-faint">${t('This invoice has no lines: its profile carries only the totals.')}</p>`}
    <div class="inv-sum" id="inv-${i}-totals">
      <div class="inv-sum-l">${adj ? `<table class="inv-t"><caption>${t('Allowances and charges')}</caption><tbody>${adj}</tbody></table>` : ''}
        ${taxes ? `<table class="inv-t"><caption>${t('Taxes')}</caption><thead><tr><th></th><th class="r">${t('Base')}</th><th class="r">${t('Amount')}</th></tr></thead><tbody>${taxes}</tbody></table>` : ''}</div>
      <table class="inv-t inv-tot"><tbody>${tot}</tbody></table>
    </div>
    ${payRows.length ? `<section class="inv-pay" id="inv-${i}-pay"><h2>${t('Payment')}</h2><dl>${payRows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></section>` : ''}
    ${inv.stamp ? `<section class="inv-pay"><h2>${t('Tax stamp (SAT)')}</h2><dl><div><dt>UUID</dt><dd class="mono">${esc(inv.stamp.uuid)}</dd></div><div><dt>${t('Stamped')}</dt><dd>${esc(inv.stamp.date.replace('T', ' '))}</dd></div>${inv.stamp.pac ? `<div><dt>PAC</dt><dd>${esc(inv.stamp.pac)}</dd></div>` : ''}</dl></section>` : ''}
    ${inv.local ? `<p class="inv-faint">${t('This CFDI has local taxes (implocal), shown in its XML and not added here.')}</p>` : ''}
    ${inv.notes.length ? `<section class="inv-notes"><h2>${t('Notes')}</h2>${inv.notes.map(n => `<p>${esc(n).replace(/\n/g, '<br>')}</p>`).join('')}</section>` : ''}
    ${allChecks}
  </article>`;
}
/* the invoice of a document: read once per text (the XML edited and saved is read again) */
function of(d) {
  const text = d.view ? d.view.text : d.src;
  if (d.invFor === text) return d.inv;
  d.invFor = text; d.inv = null;
  if (text && sniff(text)) { try { d.inv = parse(text); } catch { d.inv = null; } }
  return d.inv;
}
function render(d, ctx) {
  const P = of(d);
  const ui = d.invUi || (d.invUi = { i: 0 });
  /* an .xsig asked for its XML: drawn here as the code view draws it */
  if (d.invXml && d.view) return xmlView(d, ctx);
  if (!P) {
    ctx.body.className = 'pages';
    ctx.body.innerHTML = `<div class="pg md-body inv-pg"><div class="es"><b>${t("This isn't an invoice StellarVisor can read")}</b><p>${t('It opens UBL 2.1 (XRechnung, Peppol), CII (ZUGFeRD, Factur-X), Facturae and CFDI.')}</p>${d.view ? `<button class="btn sec sm" data-invxml>${ICON('code')}${t('Show the XML')}</button>` : ''}</div></div>`;
    ctx.body.querySelector('[data-invxml]')?.addEventListener('click', () => { d.invXml = true; R.sound && R.sound('tab_switch'); ctx.redraw(); });
    return { stats: [] };
  }
  const list = P.list, i = Math.min(ui.i, list.length - 1), inv = list[i];
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body inv-pg">
    <div class="inv-bar">${list.length > 1 ? `<div class="seg inv-seg" role="tablist" aria-label="${esc(t('Invoices in this file'))}">${list.map((x, k) => `<button role="tab" aria-selected="${k === i}" class="${k === i ? 'on' : ''}" data-invi="${k}">${esc(x.number || t('Invoice {n}', { n: k + 1 }))}</button>`).join('')}</div>` : ''}
      ${P.signed ? `<span class="inv-sig" title="${esc(t("StellarVisor shows that it is signed; it doesn't verify the signature."))}">${ICON('shield')}${t('Signed')}</span>` : ''}
      <span class="sb-sp"></span>
      <button class="btn sec sm" data-invcsv>${ICON('down')}${t('Lines as CSV')}</button>
      <button class="btn sec sm" data-invxml>${ICON('code')}${t('Show the XML')}</button></div>
    ${sheet(inv, P, i)}
  </div>`;
  const root = ctx.body.querySelector('.inv-pg');
  root.addEventListener('click', e => {
    const tab = e.target.closest('[data-invi]'); if (tab) { ui.i = +tab.dataset.invi; R.sound && R.sound('tab_switch'); ctx.redraw(); ctx.top(); return; }
    if (e.target.closest('[data-invxml]')) { d.invXml = true; R.sound && R.sound('tab_switch'); ctx.redraw(); ctx.top(); return; }
    if (e.target.closest('[data-invcsv]')) {
      const head = [t('Line'), t('Description'), t('Quantity'), t('Unit'), t('Price'), t('Tax rate'), t('Amount'), t('Currency')];
      const rows = inv.lines.map((l, k) => [l.id || k + 1, l.name, l.qty ?? '', l.unit, l.price ?? '', l.rate ?? '', l.net ?? '', inv.currency]);
      ctx.save(new TextEncoder().encode(X().csv([head, ...rows])), `${d.name.replace(/\.[^.]+$/, '')}.csv`, { name: 'CSV', extensions: ['csv'] }, 'text/csv');
    }
  });
  const bad = inv.checks.filter(c => !c.ok).length;
  return {
    stats: [[esc(inv.std === 'UBL' ? 'UBL' : inv.std === 'CII' ? 'CII' : inv.std), t('format'), inv.label], [R.num(inv.lines.length), inv.lines.length === 1 ? t('line') : t('lines')],
      bad ? [R.num(bad), bad === 1 ? t("doesn't add up") : t("don't add up")] : [inv.checks.length ? t('OK') : '—', t('sums'), inv.checks.length ? t('The sums add up') : t('Nothing to check')]],
    toc: [{ lv: 1, text: KIND()[inv.kind] || t('Invoice'), id: `inv-${i}-top` }, { lv: 1, text: t('Lines'), id: `inv-${i}-lines` }, { lv: 1, text: t('Totals'), id: `inv-${i}-totals` },
      ...(root.querySelector(`#inv-${i}-pay`) ? [{ lv: 1, text: t('Payment'), id: `inv-${i}-pay` }] : [])],
  };
}
/* the XML as the code view draws it (numbered lines in colour), with the way back */
const XML_MAX = 20000;
function xmlView(d, ctx) {
  const src = d.view.text, all = src.split('\n'), cut = all.length > XML_MAX, text = cut ? all.slice(0, XML_MAX).join('\n') : src;
  const lines = text.length < 3e6 && R.md ? R.md.highlightLines(text, 'xml') : text.split('\n').map(esc);
  ctx.body.className = 'pages';
  ctx.body.innerHTML = `<div class="pg md-body wide code-pg">${backBar(d)}<div class="cv"><pre class="ln" aria-hidden="true">${Array.from({ length: lines.length }, (_, i) => i + 1).join('\n')}</pre><pre class="cc"><code>${lines.join('\n')}</code></pre></div>${cut ? `<p class="cv-cut">${t('Showing the first {n} of {total} lines.', { n: R.num(XML_MAX), total: R.num(all.length) })}</p>` : ''}</div>`;
  ctx.body.querySelector('[data-invview]')?.addEventListener('click', () => { d.invXml = false; R.sound && R.sound('tab_switch'); ctx.redraw(); ctx.top(); });
  return { stats: [[R.num(all.length), all.length === 1 ? t('line') : t('lines')], ['XML', t('language'), 'XML']] };
}
/* the bar over an invoice's XML: what it is, and the way back to the invoice */
const backBar = d => { const P = of(d), inv = P && P.list[0]; return inv ? `<div class="inv-back">${ICON('doc')}<span>${t('This XML is an electronic invoice ({format}).', { format: esc(inv.label) })}</span><button class="btn sec sm" data-invview>${t('Show as invoice')}</button></div>` : ''; };
/* an .xml document (kind 'code') that is an invoice: js/app.js asks here before drawing it as code */
const isInvoice = d => !!(d && d.src != null && /\.xml$/i.test(d.name || '') && of(d));

/* .xsig and .xml opened here: the text (in the encoding its declaration names) */
function open(buf) {
  const text = X().decodeXml(buf);
  if (!/^\s*</.test(text.replace(/^\uFEFF/, ''))) throw new Error(t("It isn't XML: StellarVisor reads signed Facturae invoices saved as XML."));
  return { text };
}

/* ---------- the preview's sample: an XRechnung (UBL) invoice with two VAT rates ---------- */
function sample() {
  const x = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>
  <cbc:ID>RE-2026-0412</cbc:ID>
  <cbc:IssueDate>2026-11-18</cbc:IssueDate>
  <cbc:DueDate>2026-12-18</cbc:DueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:Note>Thank you for your order.</cbc:Note>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>04011000-12345-34</cbc:BuyerReference>
  <cac:OrderReference><cbc:ID>PO-7781</cbc:ID></cac:OrderReference>
  <cac:AccountingSupplierParty><cac:Party>
    <cbc:EndpointID schemeID="EM">billing@stellar-print.example</cbc:EndpointID>
    <cac:PartyName><cbc:Name>Stellar Print</cbc:Name></cac:PartyName>
    <cac:PostalAddress><cbc:StreetName>Sternstraße 12</cbc:StreetName><cbc:CityName>Berlin</cbc:CityName><cbc:PostalZone>10115</cbc:PostalZone><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
    <cac:PartyTaxScheme><cbc:CompanyID>DE123456789</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
    <cac:PartyLegalEntity><cbc:RegistrationName>Stellar Print GmbH</cbc:RegistrationName><cbc:CompanyID>HRB 98765</cbc:CompanyID></cac:PartyLegalEntity>
    <cac:Contact><cbc:Name>Lena Vogel</cbc:Name><cbc:Telephone>+49 30 1234567</cbc:Telephone><cbc:ElectronicMail>billing@stellar-print.example</cbc:ElectronicMail></cac:Contact>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party>
    <cbc:EndpointID schemeID="EM">accounts@northbridge.example</cbc:EndpointID>
    <cac:PostalAddress><cbc:StreetName>Hafenweg 4</cbc:StreetName><cbc:CityName>Hamburg</cbc:CityName><cbc:PostalZone>20457</cbc:PostalZone><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
    <cac:PartyLegalEntity><cbc:RegistrationName>Northbridge Library e.V.</cbc:RegistrationName></cac:PartyLegalEntity>
  </cac:Party></cac:AccountingCustomerParty>
  <cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode><cbc:PaymentID>RE-2026-0412</cbc:PaymentID><cac:PayeeFinancialAccount><cbc:ID>DE02120300000000202051</cbc:ID><cbc:Name>Stellar Print GmbH</cbc:Name><cac:FinancialInstitutionBranch><cbc:ID>BYLADEM1001</cbc:ID></cac:FinancialInstitutionBranch></cac:PayeeFinancialAccount></cac:PaymentMeans>
  <cac:PaymentTerms><cbc:Note>30 days net. 2 % discount if paid within 10 days.</cbc:Note></cac:PaymentTerms>
  <cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:AllowanceChargeReason>Loyalty discount</cbc:AllowanceChargeReason><cbc:Amount currencyID="EUR">20.00</cbc:Amount><cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:AllowanceCharge>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">110.45</cbc:TaxAmount>
    <cac:TaxSubtotal><cbc:TaxableAmount currencyID="EUR">530.00</cbc:TaxableAmount><cbc:TaxAmount currencyID="EUR">100.70</cbc:TaxAmount><cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>
    <cac:TaxSubtotal><cbc:TaxableAmount currencyID="EUR">139.30</cbc:TaxableAmount><cbc:TaxAmount currencyID="EUR">9.75</cbc:TaxAmount><cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>7</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="EUR">689.30</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="EUR">669.30</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="EUR">779.75</cbc:TaxInclusiveAmount><cbc:AllowanceTotalAmount currencyID="EUR">20.00</cbc:AllowanceTotalAmount><cbc:PrepaidAmount currencyID="EUR">100.00</cbc:PrepaidAmount><cbc:PayableAmount currencyID="EUR">679.75</cbc:PayableAmount></cac:LegalMonetaryTotal>
  <cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="C62">500</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">400.00</cbc:LineExtensionAmount><cac:Item><cbc:Description>A5 flyers, 4/4 colours, 170 g gloss</cbc:Description><cbc:Name>Flyers A5</cbc:Name><cac:SellersItemIdentification><cbc:ID>FLY-A5-170</cbc:ID></cac:SellersItemIdentification><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount currencyID="EUR">80.00</cbc:PriceAmount><cbc:BaseQuantity unitCode="C62">100</cbc:BaseQuantity></cac:Price></cac:InvoiceLine>
  <cac:InvoiceLine><cbc:ID>2</cbc:ID><cbc:InvoicedQuantity unitCode="HUR">2.5</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">150.00</cbc:LineExtensionAmount><cac:Item><cbc:Name>Layout and proofing</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount currencyID="EUR">60.00</cbc:PriceAmount></cac:Price></cac:InvoiceLine>
  <cac:InvoiceLine><cbc:ID>3</cbc:ID><cbc:InvoicedQuantity unitCode="C62">14</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">139.30</cbc:LineExtensionAmount><cac:Item><cbc:Name>Exhibition catalogue (book)</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>7</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount currencyID="EUR">9.95</cbc:PriceAmount></cac:Price></cac:InvoiceLine>
</ubl:Invoice>
`;
  return new TextEncoder().encode(x).buffer;
}

R.invoice = { sniff, digitsOf, parse, check, open, render, sample, isInvoice, backBar, of };
})();
