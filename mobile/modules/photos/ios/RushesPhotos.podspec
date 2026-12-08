# The app's own module (modules/photos): found by Expo autolinking, no config plugin.
Pod::Spec.new do |s|
  s.name           = 'RushesPhotos'
  s.version        = '1.0.0'
  s.summary        = 'Reads the items of a reel out of Photos'
  s.description    = 'Exports videos and fetches photos from Photos, iCloud included, into the cache for upload.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'
  s.frameworks     = 'Photos', 'AVFoundation', 'Vision'

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
end
