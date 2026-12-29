---
name: national-parks-guide
description: Build NPS visit plans with nps_* tools. Use for nearby destinations, ambiguous park names, seasonal visitation, entrance fees, visitor center hours, camping, permits or dated programs. Check identity, access and reservation evidence before committing to an itinerary.
license: Apache-2.0
metadata:
  author: "cyanheads"
  version: "1.3"
---

## Scope

Use these tools for US National Park Service sites. Campground records describe facilities and reservation arrangements. These tools cannot check vacancies or make bookings. Use other sources for driving routes and live forecasts.

## Identifiers

Carry the selected park's `parkCode` from `nps_find_parks` through the trip. Use the `id` from `nps_get_activities` to retrieve that activity's full description. Alert, campground, visitor center and event IDs identify only their own records. Keep the event ID when checking a series across pages.

## Gates

- Confirm the returned name, state, and designation match the intended destination before requesting related records. Search ranking cannot settle an ambiguous name: Glacier and Glacier Bay can both match "glacier".
- Check the selected park's alerts before recommending access-dependent activities. Read the affected location and condition, not just the category; a filtered search cannot establish that the whole park is clear.
- Check notices and coverage before concluding something is absent. A partial result, an upstream warning or an empty page beyond the matches cannot support that conclusion. Resolve `missingCodes` or unverified park codes again with `nps_find_parks` before relying on conditions for those parks. An empty curated activity or event feed does not establish that the park offers nothing to do.
- Verify date-specific availability through the campground's reservation source before calling a campsite available. Reservable and first-come counts describe inventory, not remaining sites.
- Check RV and trailer permission separately, read `rvInfo` and compare both lengths with the published limits. Resolve conflicts with the campground. Check the electrical-hookup count and confirm the specific site, amperage, water, and sewer requirements on the campground or booking page.
- Schedule a program only if `occurrenceDates` includes the visit date. Neither the series anchors nor `seriesEndDate` confirm an occurrence. Check `cancelledDates` for published cancellations. An empty occurrence list alone gives no reason for the absence.
- Before ruling out an omitted date, check `occurrenceCount` and `nextOccurrenceDate`. Resume at that date with `dateStart` and recheck the event ID, since pages can shift. For past visits, supply both bounds. NPS may omit historical dates, so a missing date cannot prove a program never ran.

## Workflows

### Camping feasibility

Resolve the destination, then compare park alerts and `nps_find_campgrounds` exceptions with the visit dates. An exception may list open hours during a primitive season or a named closure with unspecified weekday hours. Read its name, dates, and hours together.

Match the visitor’s equipment and access needs to the site type, access roads and accessibility notes. Read `amenityDetails` for seasonal limits even when an amenity is marked available. Keep unknown amenities unresolved until the campground confirms them. Check current fire restrictions with `nps_get_alerts` and the park. A fire ring alone establishes no permission to light a fire.

Compare the applicable site category in `fees` with the reservation guidance. The first fee can be for a different site type. Verify vacancies through the reservation source.

### A dated visit

Read the dated exceptions for the entrance or area the visitor will use. For a stop at a visitor center, check `nps_find_visitor_centers` for that building's hours, exceptions and physical address. A statewide search can include centers across the border. For passport stamps read the location notes even when the center offers none.

Use `nps_get_park` to check the applicable entrance category, season, exceptions, pass coverage, payment restrictions and timed entry. Verify missing details on the park page. Read the activity's `feesApply` alongside its fee text. A false flag waives no park entrance charge, and a true flag may describe that same charge.

Use curated activities for ideas. Request details from `nps_get_activities` with activity IDs alone. Check for `missingIds` and read seasonal access, timing, pet and permit guidance before choosing a route. A shared activity can list a different park first on the detail call.

Find scheduled programs with `nps_find_events`. Search by park alone to stay within that park. Adding a state also brings in events elsewhere in that state. Match the visit date to an occurrence and read the time slots and timing notes. Leave missing times unknown. Check `registrationRequired`, instructions and contacts even without a booking link. Review alerts for conflicts.

### Nearby destinations

Give `nps_find_parks` a coordinate pair to rank sites by straight-line distance. A place-name search alone ranks by relevance. Radius results exclude sites without usable coordinates. Resolve missing locations through a mapping source rather than inventing a point.

Use a map to compare actual routes. Park coordinates may be far from an entrance, campground or trailhead. A physical park address can be headquarters. Follow `directionsInfo` for the approach and keep the phone extension when calling to confirm access.

### Choosing a month

Compare the same published months across years with `nps_get_visitation`. Check each reporting unit and its gaps, including both SEQU and KICA for `seki`. Leave missing counts unknown. Visits can include repeat visitors and cannot establish live crowding or predict a particular day's turnout.
