
# StoryPage


## Properties

Name | Type
------------ | -------------
`availableYears` | Array&lt;number&gt;
`chapterMarkers` | [Array&lt;ChapterTimelineMarker&gt;](ChapterTimelineMarker.md)
`chapterPeriods` | [Array&lt;ChapterPeriodSummary&gt;](ChapterPeriodSummary.md)
`hasMore` | boolean
`hiddenDuringGame` | number
`items` | [Array&lt;StoryItem&gt;](StoryItem.md)
`monthIndex` | [StoryMonthIndex](StoryMonthIndex.md)
`nextCursor` | string
`yearPhotos` | [Array&lt;StoryYearPhoto&gt;](StoryYearPhoto.md)

## Example

```typescript
import type { StoryPage } from ''

// TODO: Update the object below with actual values
const example = {
  "availableYears": null,
  "chapterMarkers": null,
  "chapterPeriods": null,
  "hasMore": null,
  "hiddenDuringGame": null,
  "items": null,
  "monthIndex": null,
  "nextCursor": null,
  "yearPhotos": null,
} satisfies StoryPage

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as StoryPage
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


