import { describe, expect, it } from 'vitest';
import { getQuoteLines } from '@/lib/quoteBuilderCatalog';
import {
  CONTINGENCY_RATE,
  MIN_BILLABLE_HOURS,
  STAFF_HOURS_BUFFER,
  VAT_RATE,
  calcFinancials,
  calcSectionLines,
  eventHours,
  marginRateFor,
  money,
  pound,
  type QuoteFormInput,
} from '@/lib/quoteFinance';

function form(overrides: Partial<QuoteFormInput> = {}): QuoteFormInput {
  return {
    vesselType: ['WEOTT II (Avontuur)'],
    eventType: 'Christmas Event',
    eventDate: '2026-12-02',
    guestCount: '50',
    embarkation: '18:00',
    departure: '18:00',
    returnTime: '20:00',
    disembarkation: '20:00',
    menuType: [],
    repeatClient: false,
    totalCost: '',
    baseCostAuto: true,
    selectedUpgrades: [],
    marginPercent: '25',
    weeklyPeriod: 'Mon to Thur',
    dayPeriod: 'Evening',
    groupBracket: 'Standard',
    noOfTables: '15',
    selectedLineIds: [],
    ...overrides,
  };
}

describe('quoteFinance formulas', () => {
  it('keeps the catalogue rates for VAT, contingency, minimum hours, and staff buffers', () => {
    expect(VAT_RATE).toBe(0.2);
    expect(CONTINGENCY_RATE).toBe(0.0225);
    expect(MIN_BILLABLE_HOURS).toBe(4);
    expect(STAFF_HOURS_BUFFER).toBe(3);
    const manager = getQuoteLines().find((line) => line.id === 'staff_event_manager_in_house_member_of_team');
    const coordinator = getQuoteLines().find((line) => line.id === 'staff_event_coordinator_in_house_member_of_team');
    expect(manager?.staffBuffer).toBe(4);
    expect(coordinator?.multiplier).toBe('staff_hours');
    expect(coordinator?.staffBuffer).toBeUndefined();
  });

  it('prices a 3-hour event with the 4-hour floor and keeps itinerary hours at 3', () => {
    const short = form({
      embarkation: '18:45',
      departure: '19:00',
      returnTime: '21:45',
      disembarkation: '22:00',
      selectedLineIds: [
        'vessel_vessel_venue_hire',
        'staff_event_coordinator_in_house_member_of_team',
        'beverages_unlimited_drinks',
      ],
    });
    expect(eventHours(short)).toBe(3);
    const section = calcSectionLines(short);
    expect(section.hours).toBe(4);
    expect(section.lines.find((line) => line.id === 'vessel_vessel_venue_hire')?.multiplier).toBe(4);
    expect(section.lines.find((line) => line.id === 'staff_event_coordinator_in_house_member_of_team')?.multiplier).toBe(
      4 + STAFF_HOURS_BUFFER,
    );
    expect(section.lines.find((line) => line.id === 'beverages_unlimited_drinks')?.multiplier).toBe(50 * 4);
  });

  it('bills a short event for 4 hours and still adds staff buffers', () => {
    expect(eventHours(form())).toBe(2);
    const section = calcSectionLines(
      form({
        selectedLineIds: [
          'vessel_vessel_venue_hire',
          'staff_event_manager_in_house_member_of_team',
          'staff_event_coordinator_in_house_member_of_team',
        ],
      }),
    );
    expect(section.hours).toBe(4);
    const vessel = section.lines.find((line) => line.id === 'vessel_vessel_venue_hire');
    const manager = section.lines.find((line) => line.id === 'staff_event_manager_in_house_member_of_team');
    const coordinator = section.lines.find((line) => line.id === 'staff_event_coordinator_in_house_member_of_team');
    expect(vessel?.multiplier).toBe(4);
    expect(manager?.multiplier).toBe(4 + 4);
    expect(coordinator?.multiplier).toBe(4 + STAFF_HOURS_BUFFER);
    const lines = getQuoteLines();
    expect(lines.find((line) => line.id === 'staff_videographer')?.multiplier).toBe('hours');
    expect(lines.find((line) => line.id === 'staff_security_x_1')?.multiplier).toBe('hours');
    expect(lines.find((line) => line.id === 'entertainment_wine_tasting')?.multiplier).toBe('guests');
    expect(
      lines.find((line) => line.id === 'entertainment_dessert_treat_table_combination_of_sweet_and_dessert_treats')
        ?.multiplier,
    ).toBe('guests');
  });

  it('applies 2.25% contingency and 20% VAT, with client totals in whole pounds', () => {
    const fin = calcFinancials(
      form({
        selectedLineIds: ['in_house_unit_management_packing_team'],
        lineAmountOverrides: { 'Unit Management (Packing team)': 1000 },
        marginPercent: '25',
      }),
    );
    expect(fin.contingencyRate).toBe(0.0225);
    expect(fin.baseCost).toBe(money(1000 * 1.0225));
    expect(fin.vatRate).toBe(0.2);
    expect(fin.marginAmount).toBe(pound(fin.baseCost * 0.25));
    expect(fin.costToClient).toBe(pound(fin.baseCost + fin.marginAmount));
    expect(fin.vat).toBe(pound(fin.costToClient * 0.2));
    expect(fin.grand).toBe(fin.costToClient + fin.vat);
    expect(Number.isInteger(fin.costToClient)).toBe(true);
    expect(Number.isInteger(fin.vat)).toBe(true);
    expect(Number.isInteger(fin.grand)).toBe(true);
  });

  it('takes a discretionary client discount off profit and leaves the client price', () => {
    const fin = calcFinancials(
      form({
        selectedLineIds: [],
        totalCost: '10000',
        baseCostAuto: false,
        marginPercent: '25',
        repeatClient: false,
        applyClientDiscount: true,
        discountPercent: '5',
        repeatDiscountPercent: '',
      }),
    );
    expect(fin.margin).toBe(0.25);
    expect(fin.marginAmount).toBe(2500);
    expect(fin.clientDiscountAmount).toBe(625);
    expect(fin.discountAmount).toBe(0);
    expect(fin.costToClient).toBe(12500);
    expect(fin.costToClient).toBe(fin.costToClientBeforeDiscount);
    expect(fin.updatedProfit).toBe(fin.marginAmount - fin.clientDiscountAmount);
  });

  it('ignores a leftover discount percent when the client discount toggle is off', () => {
    const fin = calcFinancials(
      form({
        selectedLineIds: [],
        totalCost: '10000',
        baseCostAuto: false,
        marginPercent: '25',
        repeatClient: true,
        applyClientDiscount: false,
        discountPercent: '10',
      }),
    );
    expect(fin.margin).toBe(0.25);
    expect(fin.discountAmount).toBe(0);
    expect(fin.discountPercent).toBe(0);
    expect(fin.updatedProfit).toBe(fin.marginAmount);
  });

  it('keeps a repeat client with no typed margin at 25%', () => {
    expect(
      marginRateFor(
        form({
          repeatClient: true,
          applyClientDiscount: false,
          marginPercent: '',
          eventType: '',
          eventDate: '',
        }),
      ),
    ).toBe(0.25);
  });

  it('keeps a new client at 25% when a discount is on and no margin was typed', () => {
    const input = form({
      repeatClient: false,
      applyClientDiscount: true,
      discountPercent: '5',
      marginPercent: '',
      eventType: '',
      eventDate: '',
    });
    expect(marginRateFor(input)).toBe(0.25);
    const fin = calcFinancials({
      ...input,
      selectedLineIds: [],
      totalCost: '10000',
      baseCostAuto: false,
    });
    expect(fin.margin).toBe(0.25);
    expect(fin.marginAmount).toBe(2500);
    expect(fin.clientDiscountAmount).toBe(625);
  });

  it('keeps a repeat client at 25% and takes 10% off the pre-VAT package', () => {
    const fin = calcFinancials(
      form({
        selectedLineIds: [],
        totalCost: '8000',
        baseCostAuto: false,
        marginPercent: '',
        eventType: '',
        eventDate: '',
        repeatClient: true,
        applyRepeatDiscount: true,
        repeatDiscountPercent: '10',
      }),
    );
    expect(fin.margin).toBe(0.25);
    expect(fin.marginAmount).toBe(2000);
    expect(fin.costToClientBeforeDiscount).toBe(10000);
    expect(fin.discountAmount).toBe(1000);
    expect(fin.costToClient).toBe(9000);
  });

  it('reduces the client pre-VAT price by the repeat-client discount', () => {
    const fin = calcFinancials(
      form({
        selectedLineIds: [],
        totalCost: '8000',
        baseCostAuto: false,
        marginPercent: '25',
        repeatClient: true,
        repeatDiscountPercent: '10',
      }),
    );
    expect(fin.marginAmount).toBe(2000);
    expect(fin.costToClientBeforeDiscount).toBe(10000);
    expect(fin.discountAmount).toBe(1000);
    expect(fin.costToClient).toBe(9000);
    expect(fin.vat).toBe(1800);
    expect(fin.grand).toBe(10800);
    expect(fin.updatedProfit).toBe(1000);
  });

  it('keeps a stored repeat-client percent on the old field as a price cut', () => {
    const fin = calcFinancials(
      form({
        selectedLineIds: [],
        totalCost: '8918.04',
        baseCostAuto: false,
        marginPercent: '15',
        repeatClient: true,
        discountPercent: '5',
      }),
    );
    expect(fin.marginAmount).toBe(1338);
    expect(fin.discountAmount).toBe(513);
    expect(fin.costToClient).toBe(9743);
    expect(fin.vat).toBe(1949);
    expect(fin.grand).toBe(11692);
    expect(fin.updatedProfit).toBe(fin.marginAmount - fin.discountAmount);
  });

  it('calculates agent commission on the pre-VAT total after the repeat discount', () => {
    const fin = calcFinancials(
      form({
        selectedLineIds: [],
        totalCost: '8000',
        baseCostAuto: false,
        marginPercent: '25',
        repeatClient: true,
        repeatDiscountPercent: '10',
        agentReferral: true,
        commissionPercent: '',
      }),
    );
    expect(fin.costToClient).toBe(9000);
    expect(fin.vat).toBe(1800);
    expect(fin.commissionAmount).toBe(900);
    expect(fin.updatedProfit).toBe(100);
  });

  it('does not drop the starting margin to 15% when repeatClient is true', () => {
    const sample = form({
      repeatClient: true,
      marginPercent: '',
      eventType: '',
      eventDate: '',
      selectedLineIds: [],
      totalCost: '10000',
      baseCostAuto: false,
    });
    expect(marginRateFor(sample)).toBe(0.25);
    const fin = calcFinancials(sample);
    expect(fin.margin).toBe(0.25);
    expect(fin.marginAmount).toBe(pound(fin.baseCost * 0.25));
  });

  it('keeps a typed margin when the repeat-client switch is on', () => {
    expect(
      marginRateFor(
        form({
          repeatClient: true,
          marginPercent: '20',
          eventType: '',
          eventDate: '',
        }),
      ),
    ).toBe(0.2);
  });

  it('falls back to 25% when a flexible date has no month for the matrix', () => {
    expect(
      marginRateFor(
        form({
          repeatClient: true,
          marginPercent: '',
          eventType: 'Christmas Event',
          eventDate: '',
          dateFlexible: true,
        }),
      ),
    ).toBe(0.25);
  });

  it('enforces 4-hour minimum billing on 2-hour events', () => {
    const section = calcSectionLines(
      form({
        departure: '12:00',
        returnTime: '14:00',
        disembarkation: '14:00',
        selectedLineIds: ['vessel_vessel_venue_hire', 'staff_event_coordinator_in_house_member_of_team'],
      }),
    );
    const vesselLine = section.lines.find((line) => line.section === 'vessel');
    const coordinator = section.lines.find((line) => line.id === 'staff_event_coordinator_in_house_member_of_team');
    expect(vesselLine?.multiplier).toBe(4);
    expect(coordinator?.multiplier).toBe(4 + STAFF_HOURS_BUFFER);
  });

  it('keeps line money at 2 decimal places and rounds client pounds half away from zero via Math.round', () => {
    expect(money(10.005)).toBe(10.01);
    expect(money(10.004)).toBe(10);
    expect(pound(10.5)).toBe(11);
    expect(pound(10.4)).toBe(10);
  });
});
