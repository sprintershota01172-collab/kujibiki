import { deviceTimeZone } from './dates';
import { uuid } from './ids';
import { TRAVELER_COLORS } from './labels';
import type { Expense, Flight, Hotel, JournalEntry, PackingItem, Plan, Task, TravelDoc, Traveler, Trip } from './types';

type New<T> = Omit<T, 'id' | 'createdAt' | 'updatedAt' | 'updatedBy' | 'deleted' | '_dirty' | '_ver' | '_base'>;

export function newTraveler(name: string, index: number): Traveler {
  return { id: uuid(), name, color: TRAVELER_COLORS[index % TRAVELER_COLORS.length] };
}

export function blankTrip(me: string): New<Trip> {
  return {
    tripId: '',
    name: '',
    destination: '',
    countryCode: '',
    lat: null,
    lng: null,
    timezone: deviceTimeZone(),
    startDate: '',
    endDate: '',
    homeCurrency: 'JPY',
    localCurrency: 'JPY',
    budget: 0,
    categoryBudgets: {},
    travelers: [newTraveler(me || 'わたし', 0)],
    cover: { kind: 'gradient', value: Math.floor(Math.random() * 8) },
    moveMode: 'transit',
    notes: '',
    rating: 0,
    review: '',
  };
}

export function blankPlan(tripId: string, date: string, currency: string): New<Plan> {
  return {
    tripId,
    date,
    type: 'sightseeing',
    title: '',
    startTime: '',
    endTime: '',
    durationMin: null,
    address: '',
    lat: null,
    lng: null,
    mapUrl: '',
    bookingRef: '',
    cost: null,
    currency,
    photoIds: [],
    memo: '',
    url: '',
    caution: '',
    order: 0,
    visited: false,
    favorite: false,
    needsBooking: false,
    booked: false,
    expenseId: null,
  };
}

export function blankFlight(tripId: string, date: string, currency: string): New<Flight> {
  return {
    tripId,
    airline: '',
    flightNo: '',
    fromCode: '',
    fromName: '',
    depDate: date,
    depTime: '',
    depTz: deviceTimeZone(),
    depTerminal: '',
    toCode: '',
    toName: '',
    arrDate: date,
    arrTime: '',
    arrTz: deviceTimeZone(),
    arrTerminal: '',
    seat: '',
    bookingRef: '',
    baggage: '',
    price: null,
    currency,
    attachmentIds: [],
    memo: '',
    expenseId: null,
  };
}

export function blankHotel(tripId: string, checkIn: string, checkOut: string, currency: string): New<Hotel> {
  return {
    tripId,
    name: '',
    address: '',
    lat: null,
    lng: null,
    checkInDate: checkIn,
    checkInTime: '15:00',
    checkOutDate: checkOut,
    checkOutTime: '11:00',
    bookingRef: '',
    roomType: '',
    price: null,
    currency,
    phone: '',
    url: '',
    attachmentIds: [],
    memo: '',
    expenseId: null,
  };
}

export function blankExpense(tripId: string, date: string, currency: string, home: string): New<Expense> {
  return {
    tripId,
    title: '',
    category: 'food',
    amount: 0,
    currency,
    rate: currency === home ? 1 : 0,
    rateSource: currency === home ? 'same' : 'manual',
    rateFetchedAt: null,
    amountHome: 0,
    date,
    status: 'confirmed',
    paid: true,
    paidBy: null,
    splitWith: [],
    receiptIds: [],
    memo: '',
    source: null,
  };
}

export function blankPacking(tripId: string): New<PackingItem> {
  return { tripId, name: '', category: 'other', checked: false, assignee: null, qty: 1, order: Date.now() };
}

export function blankTask(tripId: string): New<Task> {
  return { tripId, title: '', due: '', done: false };
}

export function blankDoc(tripId: string): New<TravelDoc> {
  return { tripId, type: 'other', title: '', attachmentIds: [], memo: '', pinned: false };
}

export function blankJournal(tripId: string, date: string): New<JournalEntry> {
  return { tripId, date, title: '', text: '', photoIds: [], placeName: '', favorite: false };
}
