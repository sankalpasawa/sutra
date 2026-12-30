/** The name of a project out of its first request. */
import { nameFromRequest } from '../screens/new/words'

describe('nameFromRequest', () => {
  it.each([
    ['Make me a booking app for dance studios: classes, places, payment', 'Booking app for dance studios'],
    ['Make a summer menu', 'Summer menu'],
    ['1. Make a small site 2. Send it to me', 'Small site'],
    ['- a list of all our suppliers\n- with their prices', 'List of all our suppliers'],
    ['https://example.com/pricing make a page like this one', 'Page like this one'],
    ['Hello! Can you build me a tool that sorts my photos by place?', 'Tool that sorts my photos'],
    ['Hi there, a flyer for Saturday', 'Flyer for Saturday'],
    ['Dear team, please make a flyer', 'Flyer'],
    ['I want you to look at the attached file', 'Attached file'],
    ['Fix the bug in D:\\work\\shop\\cart.py', 'Fix the bug'],
    ['Look through ~/notes/2026 and write a summary', 'Look through and write a summary'],
    ['# **Booking app**\nFor dance studios.', 'Booking app'],
    ['Newsletter: every Friday, the new classes', 'Newsletter every Friday'],
    ['A Node.js server for v1.2 of the shop', 'Node.js server for v1.2'],
    ['Hi-fi shop site', 'Hi-fi shop site'],
    ['A case for the iPhone 17. It should be blue', 'Case for the iPhone 17'],
  ])('%s', (request, name) => expect(nameFromRequest(request)).toBe(name))

  it.each(['', '   ', 'make me a', 'Hello!', 'https://example.com', '1.'])('%j says nothing, so it is a new project', (request) => expect(nameFromRequest(request)).toBe('New project'))

  it('is never one that is taken, and never longer than a name may be', () => {
    expect(nameFromRequest('Make a summer menu', ['Summer Menu', 'summer menu 2'])).toBe('Summer menu 3')
    expect(nameFromRequest('x'.repeat(400)).length).toBe(48)
  })
})
