# NotificationsApi

All URIs are relative to *http://localhost*

| Method | HTTP request | Description |
|------------- | ------------- | -------------|
| [**dismissGentleSuggestion**](NotificationsApi.md#dismissgentlesuggestion) | **POST** /api/v1/spaces/{spaceId}/gentle-prompts/{occasionId}/dismiss | Dismiss Suggestion |
| [**dismissNotifications**](NotificationsApi.md#dismissnotifications) | **POST** /api/v1/spaces/{spaceId}/notifications/dismiss | Dismiss Notifications |
| [**excludeGentleMemory**](NotificationsApi.md#excludegentlememory) | **PUT** /api/v1/spaces/{spaceId}/gentle-prompts/memories/{memoryId}/exclusion | Exclude Memory |
| [**findSettledNotifications**](NotificationsApi.md#findsettlednotifications) | **POST** /api/v1/spaces/{spaceId}/notifications/settled | Find Settled Notifications |
| [**getDevicePushConfiguration**](NotificationsApi.md#getdevicepushconfiguration) | **GET** /api/v1/push-endpoints/configuration | Get Device Push Configuration |
| [**getGentleSuggestion**](NotificationsApi.md#getgentlesuggestion) | **GET** /api/v1/spaces/{spaceId}/gentle-prompts/suggestion | Get Suggestion |
| [**getNotificationUnreadCount**](NotificationsApi.md#getnotificationunreadcount) | **GET** /api/v1/spaces/{spaceId}/notifications/unread-count | Get Notification Unread Count |
| [**getNotifications**](NotificationsApi.md#getnotifications) | **GET** /api/v1/spaces/{spaceId}/notifications | Get Notifications |
| [**getOwnNotificationPreferences**](NotificationsApi.md#getownnotificationpreferences) | **GET** /api/v1/notification-preferences | Get Own Notification Preferences |
| [**getUnifiedPushConfiguration**](NotificationsApi.md#getunifiedpushconfiguration) | **GET** /api/v1/push-endpoints/unifiedpush-configuration | Get Unified Push Configuration |
| [**getWirNotices**](NotificationsApi.md#getwirnotices) | **GET** /api/v1/spaces/{spaceId}/notifications/wir | Get Wir Notices |
| [**markAllNotificationsRead**](NotificationsApi.md#markallnotificationsread) | **POST** /api/v1/spaces/{spaceId}/notifications/read-all | Mark All Notifications Read |
| [**markNotificationRead**](NotificationsApi.md#marknotificationread) | **POST** /api/v1/spaces/{spaceId}/notifications/{notificationId}/read | Mark Notification Read |
| [**openGentleSuggestion**](NotificationsApi.md#opengentlesuggestion) | **POST** /api/v1/spaces/{spaceId}/gentle-prompts/{occasionId}/open | Open Suggestion |
| [**openNotification**](NotificationsApi.md#opennotification) | **POST** /api/v1/spaces/{spaceId}/notifications/{notificationId}/open | Open Notification |
| [**recordGentleUse**](NotificationsApi.md#recordgentleuse) | **POST** /api/v1/spaces/{spaceId}/gentle-prompts/use | Record Use |
| [**registerOwnPushEndpoint**](NotificationsApi.md#registerownpushendpoint) | **POST** /api/v1/push-endpoints | Register Own Push Endpoint |
| [**restoreNotifications**](NotificationsApi.md#restorenotifications) | **POST** /api/v1/spaces/{spaceId}/notifications/restore | Restore Notifications |
| [**revokeOwnPushEndpoint**](NotificationsApi.md#revokeownpushendpoint) | **DELETE** /api/v1/push-endpoints/{endpointId} | Revoke Own Push Endpoint |
| [**sendPartnerQuickAction**](NotificationsApi.md#sendpartnerquickaction) | **POST** /api/v1/spaces/{spaceId}/partner-quick-actions | Send Partner Quick Action |
| [**sendThinkingOfYou**](NotificationsApi.md#sendthinkingofyou) | **POST** /api/v1/spaces/{spaceId}/thinking-of-you | Send Thinking Of You |
| [**updateOwnNotificationPreference**](NotificationsApi.md#updateownnotificationpreference) | **PATCH** /api/v1/notification-preferences/{kind}/{channel} | Update Own Notification Preference |
| [**updateOwnQuietHours**](NotificationsApi.md#updateownquiethours) | **PATCH** /api/v1/notification-preferences/quiet-hours | Update Own Quiet Hours |



## dismissGentleSuggestion

> dismissGentleSuggestion(occasionId, spaceId)

Dismiss Suggestion

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { DismissGentleSuggestionRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    occasionId: occasionId_example,
    // string
    spaceId: spaceId_example,
  } satisfies DismissGentleSuggestionRequest;

  try {
    const data = await api.dismissGentleSuggestion(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **occasionId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

`void` (Empty response body)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **204** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## dismissNotifications

> NotificationsDismissed dismissNotifications(spaceId, notificationsDismiss)

Dismiss Notifications

Remove notices from the caller\&#39;s own list, never their content or the partner\&#39;s list.

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { DismissNotificationsRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // NotificationsDismiss
    notificationsDismiss: ...,
  } satisfies DismissNotificationsRequest;

  try {
    const data = await api.dismissNotifications(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **notificationsDismiss** | [NotificationsDismiss](NotificationsDismiss.md) |  | |

### Return type

[**NotificationsDismissed**](NotificationsDismissed.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## excludeGentleMemory

> excludeGentleMemory(memoryId, spaceId)

Exclude Memory

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { ExcludeGentleMemoryRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    memoryId: memoryId_example,
    // string
    spaceId: spaceId_example,
  } satisfies ExcludeGentleMemoryRequest;

  try {
    const data = await api.excludeGentleMemory(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **memoryId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

`void` (Empty response body)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **204** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## findSettledNotifications

> SettledNotifications findSettledNotifications(spaceId, settledNotificationsQuery)

Find Settled Notifications

Tell a device which tray notices it can withdraw (#2345); changes nothing.

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { FindSettledNotificationsRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // SettledNotificationsQuery
    settledNotificationsQuery: ...,
  } satisfies FindSettledNotificationsRequest;

  try {
    const data = await api.findSettledNotifications(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **settledNotificationsQuery** | [SettledNotificationsQuery](SettledNotificationsQuery.md) |  | |

### Return type

[**SettledNotifications**](SettledNotifications.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getDevicePushConfiguration

> DevicePushConfiguration getDevicePushConfiguration()

Get Device Push Configuration

Expose only configured public transport metadata to an authenticated device.

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { GetDevicePushConfigurationRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  try {
    const data = await api.getDevicePushConfiguration();
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters

This endpoint does not need any parameter.

### Return type

[**DevicePushConfiguration**](DevicePushConfiguration.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **503** | A capability required for this operation is not configured on this instance. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getGentleSuggestion

> GentleSuggestion getGentleSuggestion(spaceId)

Get Suggestion

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { GetGentleSuggestionRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies GetGentleSuggestionRequest;

  try {
    const data = await api.getGentleSuggestion(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**GentleSuggestion**](GentleSuggestion.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getNotificationUnreadCount

> NotificationUnreadCount getNotificationUnreadCount(spaceId)

Get Notification Unread Count

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { GetNotificationUnreadCountRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies GetNotificationUnreadCountRequest;

  try {
    const data = await api.getNotificationUnreadCount(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**NotificationUnreadCount**](NotificationUnreadCount.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getNotifications

> NotificationPage getNotifications(spaceId, cursor, limit)

Get Notifications

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { GetNotificationsRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // string (optional)
    cursor: cursor_example,
    // number (optional)
    limit: 56,
  } satisfies GetNotificationsRequest;

  try {
    const data = await api.getNotifications(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **cursor** | `string` |  | [Optional] [Defaults to `undefined`] |
| **limit** | `number` |  | [Optional] [Defaults to `25`] |

### Return type

[**NotificationPage**](NotificationPage.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **400** | The request is syntactically valid but cannot be processed in this form. |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getOwnNotificationPreferences

> NotificationPreferencesView getOwnNotificationPreferences()

Get Own Notification Preferences

Keep persisted choice, policy eligibility and transport readiness distinct.

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { GetOwnNotificationPreferencesRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  try {
    const data = await api.getOwnNotificationPreferences();
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters

This endpoint does not need any parameter.

### Return type

[**NotificationPreferencesView**](NotificationPreferencesView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **503** | A capability required for this operation is not configured on this instance. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getUnifiedPushConfiguration

> UnifiedPushConfiguration getUnifiedPushConfiguration()

Get Unified Push Configuration

Expose the public VAPID key to an authenticated device connector.

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { GetUnifiedPushConfigurationRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  try {
    const data = await api.getUnifiedPushConfiguration();
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters

This endpoint does not need any parameter.

### Return type

[**UnifiedPushConfiguration**](UnifiedPushConfiguration.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **503** | A capability required for this operation is not configured on this instance. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## getWirNotices

> WirNotices getWirNotices(spaceId)

Get Wir Notices

What is new for the reader, as Wir tiles (#2345 B); reading it changes nothing.

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { GetWirNoticesRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies GetWirNoticesRequest;

  try {
    const data = await api.getWirNotices(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**WirNotices**](WirNotices.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## markAllNotificationsRead

> NotificationsReadAllResult markAllNotificationsRead(spaceId)

Mark All Notifications Read

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { MarkAllNotificationsReadRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    spaceId: spaceId_example,
  } satisfies MarkAllNotificationsReadRequest;

  try {
    const data = await api.markAllNotificationsRead(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**NotificationsReadAllResult**](NotificationsReadAllResult.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## markNotificationRead

> NotificationItem markNotificationRead(notificationId, spaceId)

Mark Notification Read

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { MarkNotificationReadRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    notificationId: notificationId_example,
    // string
    spaceId: spaceId_example,
  } satisfies MarkNotificationReadRequest;

  try {
    const data = await api.markNotificationRead(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **notificationId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**NotificationItem**](NotificationItem.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## openGentleSuggestion

> GentleSuggestion openGentleSuggestion(occasionId, spaceId)

Open Suggestion

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { OpenGentleSuggestionRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    occasionId: occasionId_example,
    // string
    spaceId: spaceId_example,
  } satisfies OpenGentleSuggestionRequest;

  try {
    const data = await api.openGentleSuggestion(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **occasionId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**GentleSuggestion**](GentleSuggestion.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## openNotification

> NotificationItem openNotification(notificationId, spaceId)

Open Notification

Resolve an explicit external tap even when the recipient hides Center entries.  This never enables ambient in-app presentation. Recipient, source visibility, expiry and mutual-reveal checks remain identical to the normal read action.

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { OpenNotificationRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    notificationId: notificationId_example,
    // string
    spaceId: spaceId_example,
  } satisfies OpenNotificationRequest;

  try {
    const data = await api.openNotification(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **notificationId** | `string` |  | [Defaults to `undefined`] |
| **spaceId** | `string` |  | [Defaults to `undefined`] |

### Return type

[**NotificationItem**](NotificationItem.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## recordGentleUse

> recordGentleUse(spaceId, gentleUseReceipt)

Record Use

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { RecordGentleUseRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // GentleUseReceipt
    gentleUseReceipt: ...,
  } satisfies RecordGentleUseRequest;

  try {
    const data = await api.recordGentleUse(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **gentleUseReceipt** | [GentleUseReceipt](GentleUseReceipt.md) |  | |

### Return type

`void` (Empty response body)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **204** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## registerOwnPushEndpoint

> PushEndpointRegistrationResult registerOwnPushEndpoint(pushEndpointRegistration)

Register Own Push Endpoint

Accept only configured transports and return no endpoint secret.

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { RegisterOwnPushEndpointRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // PushEndpointRegistration
    pushEndpointRegistration: ...,
  } satisfies RegisterOwnPushEndpointRequest;

  try {
    const data = await api.registerOwnPushEndpoint(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **pushEndpointRegistration** | [PushEndpointRegistration](PushEndpointRegistration.md) |  | |

### Return type

[**PushEndpointRegistrationResult**](PushEndpointRegistrationResult.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |
| **429** | Too many attempts occurred within the allowed time window. |  -  |
| **503** | A capability required for this operation is not configured on this instance. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## restoreNotifications

> NotificationsRestored restoreNotifications(spaceId, notificationsRestore)

Restore Notifications

Undo one removal by the moment it was made.

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { RestoreNotificationsRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // NotificationsRestore
    notificationsRestore: ...,
  } satisfies RestoreNotificationsRequest;

  try {
    const data = await api.restoreNotifications(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **notificationsRestore** | [NotificationsRestore](NotificationsRestore.md) |  | |

### Return type

[**NotificationsRestored**](NotificationsRestored.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## revokeOwnPushEndpoint

> revokeOwnPushEndpoint(endpointId)

Revoke Own Push Endpoint

Keep foreign and unknown IDs indistinguishable to the caller.

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { RevokeOwnPushEndpointRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    endpointId: endpointId_example,
  } satisfies RevokeOwnPushEndpointRequest;

  try {
    const data = await api.revokeOwnPushEndpoint(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **endpointId** | `string` |  | [Defaults to `undefined`] |

### Return type

`void` (Empty response body)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **204** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **503** | A capability required for this operation is not configured on this instance. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## sendPartnerQuickAction

> PartnerQuickActionAccepted sendPartnerQuickAction(spaceId, partnerQuickActionCreate)

Send Partner Quick Action

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { SendPartnerQuickActionRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // PartnerQuickActionCreate
    partnerQuickActionCreate: ...,
  } satisfies SendPartnerQuickActionRequest;

  try {
    const data = await api.sendPartnerQuickAction(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **partnerQuickActionCreate** | [PartnerQuickActionCreate](PartnerQuickActionCreate.md) |  | |

### Return type

[**PartnerQuickActionAccepted**](PartnerQuickActionAccepted.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **202** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **403** | The caller is authenticated but is not authorized for this operation. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |
| **429** | Too many attempts occurred within the allowed time window. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## sendThinkingOfYou

> ThinkingOfYouAccepted sendThinkingOfYou(spaceId, thinkingOfYouCreate)

Send Thinking Of You

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { SendThinkingOfYouRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // string
    spaceId: spaceId_example,
    // ThinkingOfYouCreate
    thinkingOfYouCreate: ...,
  } satisfies SendThinkingOfYouRequest;

  try {
    const data = await api.sendThinkingOfYou(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **spaceId** | `string` |  | [Defaults to `undefined`] |
| **thinkingOfYouCreate** | [ThinkingOfYouCreate](ThinkingOfYouCreate.md) |  | |

### Return type

[**ThinkingOfYouAccepted**](ThinkingOfYouAccepted.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **202** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **404** | The resource does not exist or is not visible to the caller. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |
| **429** | Too many attempts occurred within the allowed time window. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## updateOwnNotificationPreference

> NotificationPreferenceUpdated updateOwnNotificationPreference(kind, channel, notificationPreferenceUpdate)

Update Own Notification Preference

Change only the authenticated recipient\&#39;s implemented channel choice.

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { UpdateOwnNotificationPreferenceRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // NotificationKind
    kind: ...,
    // NotificationChannel
    channel: ...,
    // NotificationPreferenceUpdate
    notificationPreferenceUpdate: ...,
  } satisfies UpdateOwnNotificationPreferenceRequest;

  try {
    const data = await api.updateOwnNotificationPreference(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **kind** | `NotificationKind` |  | [Defaults to `undefined`] [Enum: ONCE_MESSAGE_RECEIVED, GENTLE_PROMPT, REMINDER_CREATED, TRANSFER_READY, TRANSFER_COMPLETED, TRANSFER_FAILED, VIDEO_PROCESSING_FAILED, PLAN_CREATED, PLAN_CHANGED, PLAN_CANCELLED, WISH_SELECTION_SHARED, WISH_SELECTION_READY, WISH_SELECTION_RANDOM_REQUESTED, WISH_SELECTION_RANDOM_ACCEPTED, WISH_SELECTION_RANDOM_DECLINED, HEART_HUNT_HIDDEN, HEART_HUNT_FOUND, PHOTO_REACTION, PARTNER_JOINED, COUPLE_EXPERIENCE_SHARED, COMMENT_CREATED, THINKING_OF_YOU, PARTNER_KISS, PARTNER_CHECK_IN, REMINDER_DUE, WISH_REMINDER_DUE, WISH_DATE_PROPOSED, WISH_DATE_COUNTERED, WISH_DATE_ACCEPTED, COLLECTION_SENT, PICTURE_PING_PONG_TURN, PICTURE_PING_PONG_FINISHED, COUPLE_GAME_TURN, COUPLE_GAME_EXPIRING, SHARED_NOTE_CREATED, SHARED_NOTE_CHANGED, GARDEN_SEED_ARRIVED, RECAP_READY, RECAP_GREW, SUPPORT_REPLY, OPERATOR_ALERT, SPACE_DELETION_PROPOSED, SHARED_FEATURE_SUGGESTED, SHARED_FEATURE_ACCEPTED, EXPERIENCE_GIFT_HAPPINESS, EXPERIENCE_GIFT_TIME_TRAVEL] |
| **channel** | `NotificationChannel` |  | [Defaults to `undefined`] [Enum: IN_APP, PUSH, EMAIL] |
| **notificationPreferenceUpdate** | [NotificationPreferenceUpdate](NotificationPreferenceUpdate.md) |  | |

### Return type

[**NotificationPreferenceUpdated**](NotificationPreferenceUpdated.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |
| **503** | A capability required for this operation is not configured on this instance. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


## updateOwnQuietHours

> QuietHoursView updateOwnQuietHours(quietHoursUpdate)

Update Own Quiet Hours

Set or clear only the authenticated recipient\&#39;s daily delivery window.

### Example

```ts
import {
  Configuration,
  NotificationsApi,
} from '';
import type { UpdateOwnQuietHoursRequest } from '';

async function example() {
  console.log("🚀 Testing  SDK...");
  const api = new NotificationsApi();

  const body = {
    // QuietHoursUpdate
    quietHoursUpdate: ...,
  } satisfies UpdateOwnQuietHoursRequest;

  try {
    const data = await api.updateOwnQuietHours(body);
    console.log(data);
  } catch (error) {
    console.error(error);
  }
}

// Run the test
example().catch(console.error);
```

### Parameters


| Name | Type | Description  | Notes |
|------------- | ------------- | ------------- | -------------|
| **quietHoursUpdate** | [QuietHoursUpdate](QuietHoursUpdate.md) |  | |

### Return type

[**QuietHoursView**](QuietHoursView.md)

### Authorization

No authorization required

### HTTP request headers

- **Content-Type**: `application/json`
- **Accept**: `application/json`


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
| **200** | Successful Response |  -  |
| **401** | Authentication is missing, invalid, or the session has expired. |  -  |
| **409** | The request conflicts with the current state of the resource. |  -  |
| **422** | Request parameters or domain inputs are invalid. |  -  |
| **503** | A capability required for this operation is not configured on this instance. |  -  |

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)

