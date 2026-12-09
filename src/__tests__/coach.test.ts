import { describe, expect, it } from 'vitest'
import { tablesFor } from '../lib/coach'

describe('trainer sharing', () => {
  it('maps the areas a member picks to exactly those tables (plus their profile)', () => {
    expect(tablesFor(['training']).sort()).toEqual(['cardio', 'profile', 'program', 'prs', 'workouts'])
    expect(tablesFor(['food', 'body']).sort()).toEqual(['daily', 'foods', 'profile', 'scans'])
    expect(tablesFor(['photos'])).toContain('photos')
    expect(tablesFor(['training'])).not.toContain('photos')
    expect(tablesFor(['training'])).not.toContain('foods')
  })
})
