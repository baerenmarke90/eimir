
# PersonOverviewItem


## Properties

Name | Type
------------ | -------------
`latestOn` | Date
`matchedMoment` | [PersonMatchedMoment](PersonMatchedMoment.md)
`momentCount` | number
`personId` | string

## Example

```typescript
import type { PersonOverviewItem } from ''

// TODO: Update the object below with actual values
const example = {
  "latestOn": null,
  "matchedMoment": null,
  "momentCount": null,
  "personId": null,
} satisfies PersonOverviewItem

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as PersonOverviewItem
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


