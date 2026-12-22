/**
 * Independent quote arithmetic. Paste beside NexusApi.gs and redeploy the web app.
 *
 * NexusApi routes action "FinanceCheck" here. For each quote this file
 * recomputes hours, line totals, contingency, margin, the three adjustments,
 * VAT and the grand total. When those figures do not match the quote the
 * app just produced, it emails the developer. It does not return an error
 * the quote screen could turn into a toast or an alert.
 *
 * Rules are the ones locked in artifacts/workspace-suite/Finance.md.
 * Override the recipient with Script property DEVELOPER_EMAIL.
 */

var FINANCE_DEVELOPER_EMAIL = 'iank.njenga@gmail.com';
var FINANCE_VAT = 0.2;
var FINANCE_CONTINGENCY = 0.0225;
var FINANCE_STAFF_BUFFER = 3;

var FINANCE_LOCKED_MULTIPLIER = {
  staff_videographer: 'hours',
  staff_security_x_1: 'hours',
  entertainment_dessert_treat_table_combination_of_sweet_and_dessert_treats: 'guests',
  entertainment_wine_tasting: 'guests',
};

function checkQuoteFinance_(req) {
  var list = req && req.quotes && req.quotes.length ? req.quotes : [req || {}];
  var failed = 0;
  var i;
  for (i = 0; i < list.length; i++) {
    if (!financeQuoteMatches_(list[i])) failed++;
  }
  return { ok: true, checked: list.length, failed: failed };
}

function financeQuoteMatches_(quote) {
  try {
    var independent = financeSettle_(quote);
    var stated = quote.stated || {};
    var diffs = financeDiffs_(stated, independent);
    if (!diffs.length) return true;
    financeEmailMismatch_(quote, diffs);
    return false;
  } catch (err) {
    financeEmailMismatch_(quote, ['The independent calculation could not finish: ' + err]);
    return false;
  }
}

function financeEmailMismatch_(quote, diffs) {
  try {
    var ref = String((quote && quote.reference) || 'unreferenced quote');
    MailApp.sendEmail({
      to: financeDeveloperEmail_(),
      subject: 'Nexus quote math does not check out — ' + ref,
      body: [
        'The quote screen and the separate finance check disagree.',
        'Reference: ' + ref,
        '',
        diffs.join('\n'),
        '',
        'No alert was shown in the quote builder.',
      ].join('\n'),
    });
  } catch (err) {
    /* A mail failure must not become a quote-screen error. */
  }
}

function financeDeveloperEmail_() {
  try {
    var stored = PropertiesService.getScriptProperties().getProperty('DEVELOPER_EMAIL');
    if (stored) return String(stored);
  } catch (err) {
    /* Fall through to the project developer. */
  }
  return FINANCE_DEVELOPER_EMAIL;
}

function financeSettle_(quote) {
  var hours = financeHours_(quote);
  var guests = Number(quote.guests) || 0;
  var tables = Number(quote.tables) || 0;
  var lines = quote.lines || [];
  var subtotal = 0;
  var i;
  for (i = 0; i < lines.length; i++) {
    subtotal += financeLineAmount_(lines[i], hours, guests, tables);
  }
  var weott = quote.manualWeott != null && quote.manualWeott !== '' && isFinite(Number(quote.manualWeott))
    ? financeMoney_(Number(quote.manualWeott))
    : financeMoney_(subtotal * (1 + FINANCE_CONTINGENCY));
  var marginRate = Number(quote.marginRate) || 0;
  var margin = financePound_(weott * marginRate);
  var packagePreVat = financePound_(weott + margin);
  var repeatPct = Number(quote.repeatPct) || 0;
  var clientPct = Number(quote.clientPct) || 0;
  var commissionPct = Number(quote.commissionPct) || 0;
  var repeatAmount = financePound_(packagePreVat * repeatPct);
  var costToClient = packagePreVat - repeatAmount;
  var clientAmount = financePound_(costToClient * clientPct);
  var commission = financePound_(costToClient * commissionPct);
  var profit = margin - repeatAmount - clientAmount - commission;
  var vat = financePound_(costToClient * FINANCE_VAT);
  return {
    hours: hours,
    weott: weott,
    margin: margin,
    costToClient: costToClient,
    vat: vat,
    grand: costToClient + vat,
    profit: profit,
  };
}

function financeLineAmount_(line, hours, guests, tables) {
  if (line.fixed) return Number(line.fixedAmount) || 0;
  var kind = FINANCE_LOCKED_MULTIPLIER[line.id] || line.multiplier || 'set';
  var mult = 1;
  if (kind === 'vessel_hours' || kind === 'hours') mult = hours;
  else if (kind === 'staff_hours') {
    var buffer = line.staffBuffer != null && line.staffBuffer !== '' ? Number(line.staffBuffer) : FINANCE_STAFF_BUFFER;
    mult = hours + buffer;
  } else if (kind === 'guests') mult = guests;
  else if (kind === 'guests_hours') mult = guests * hours;
  else if (kind === 'tables') mult = Math.max(0, tables);
  else mult = 1;
  return (Number(line.unitRate) || 0) * mult;
}

function financeHours_(quote) {
  var start = financeClock_(quote.departure);
  if (start == null) start = financeClock_(quote.embarkation);
  var finish = financeClock_(quote.disembarkation);
  if (finish == null) finish = financeClock_(quote.returnTime);
  if (start == null || finish == null || finish <= start) return 0;
  var actual = Math.round(((finish - start) / 60) * 100) / 100;
  return Math.max(actual, 4);
}

function financeClock_(value) {
  var match = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function financeMoney_(n) {
  if (!isFinite(n)) return 0;
  return Math.round((n + 1e-10) * 100) / 100;
}

function financePound_(n) {
  if (!isFinite(n)) return 0;
  return Math.round(n + 1e-10);
}

function financeDiffs_(stated, independent) {
  var rows = [
    ['hours', stated.hours, independent.hours, 0.001],
    ['weott', stated.weott, independent.weott, 0.02],
    ['margin', stated.margin, independent.margin, 0],
    ['costToClient', stated.costToClient, independent.costToClient, 0],
    ['vat', stated.vat, independent.vat, 0],
    ['grand', stated.grand, independent.grand, 0],
    ['profit', stated.profit, independent.profit, 0],
  ];
  var out = [];
  var i;
  for (i = 0; i < rows.length; i++) {
    var name = rows[i][0];
    var appValue = Number(rows[i][1]);
    var checkValue = Number(rows[i][2]);
    var tolerance = rows[i][3];
    if (!isFinite(appValue) || Math.abs(appValue - checkValue) > tolerance) {
      out.push(name + ': quote screen ' + appValue + ', independent check ' + checkValue);
    }
  }
  return out;
}
