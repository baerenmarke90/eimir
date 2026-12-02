
# DashboardItem


## Properties

Name | Type
------------ | -------------
`concealed` | boolean
`createdAt` | Date
`gallery` | [Array&lt;DashboardMedia&gt;](DashboardMedia.md)
`heartMomentPreview` | [DashboardMedia](DashboardMedia.md)
`id` | string
`milestonePreview` | [DashboardMedia](DashboardMedia.md)
`occurredOn` | Date
`previewAttachmentId` | string
`previewHasThumbnail` | boolean
`previewIsSensitive` | boolean
`scheduledAt` | Date
`scheduledOn` | Date
`scheduledUntil` | Date
`titleOrText` | string
`type` | [DashboardItemType](DashboardItemType.md)

## Example

```typescript
import type { DashboardItem } from ''

// TODO: Update the object below with actual values
const example = {
  "concealed": null,
  "createdAt": null,
  "gallery": null,
  "heartMomentPreview": null,
  "id": null,
  "milestonePreview": null,
  "occurredOn": null,
  "previewAttachmentId": null,
  "previewHasThumbnail": null,
  "previewIsSensitive": null,
  "scheduledAt": null,
  "scheduledOn": null,
  "scheduledUntil": null,
  "titleOrText": null,
  "type": null,
} satisfies DashboardItem

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as DashboardItem
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


