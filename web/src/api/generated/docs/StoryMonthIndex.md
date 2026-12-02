
# StoryMonthIndex

The whole diary at a glance, for jumping to a month that is not loaded yet.  Sent on the first page only. `months` lists every month with entries, newest first; `chapters` lists every chapter whose start marker belongs to this timeline, newest start first.

## Properties

Name | Type
------------ | -------------
`chapters` | [Array&lt;ChapterPeriodSummary&gt;](ChapterPeriodSummary.md)
`months` | [Array&lt;StoryMonthCount&gt;](StoryMonthCount.md)

## Example

```typescript
import type { StoryMonthIndex } from ''

// TODO: Update the object below with actual values
const example = {
  "chapters": null,
  "months": null,
} satisfies StoryMonthIndex

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as StoryMonthIndex
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


