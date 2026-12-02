
# RestingPlan

A Plan that rests with its Wish, read-only.  ``plan`` has no date and no capability. The schedule it had is in the ``former...`` fields and may lie in the past.

## Properties

Name | Type
------------ | -------------
`contents` | [PlanContents](PlanContents.md)
`formerPlannedEnd` | Date
`formerPlannedOn` | Date
`formerPlannedStart` | Date
`formerPlannedUntil` | Date
`plan` | [PlanDetail](PlanDetail.md)
`restingSince` | Date

## Example

```typescript
import type { RestingPlan } from ''

// TODO: Update the object below with actual values
const example = {
  "contents": null,
  "formerPlannedEnd": null,
  "formerPlannedOn": null,
  "formerPlannedStart": null,
  "formerPlannedUntil": null,
  "plan": null,
  "restingSince": null,
} satisfies RestingPlan

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as RestingPlan
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


