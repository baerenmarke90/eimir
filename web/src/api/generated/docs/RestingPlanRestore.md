
# RestingPlanRestore

Plan the resting Plan again.  ``FORMER`` takes the date it had, ``NONE`` leaves it without a date and ``SCHEDULE`` uses ``schedule``.

## Properties

Name | Type
------------ | -------------
`planVersion` | number
`schedule` | [PlanSchedule](PlanSchedule.md)
`when` | string

## Example

```typescript
import type { RestingPlanRestore } from ''

// TODO: Update the object below with actual values
const example = {
  "planVersion": null,
  "schedule": null,
  "when": null,
} satisfies RestingPlanRestore

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as RestingPlanRestore
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


