#!/bin/zsh
# What can be checked of the background upload spike without a phone (no network, no simulator, about a minute): the
# extension's rules, that it compiles for iOS 27 devices, that prebuild adds it only with RUSHES_BG_SYNC=1, and that the
# target it adds builds unsigned. Prebuilds a copy of mobile/ in a temp folder, so mobile/ios is left alone.
# Run from anywhere: zsh mobile/plugins/check-photos-upload.sh
set -e # a line starting with ! does not stop it, so those end in || exit 1
mobile=${0:A:h:h}
ext=$mobile/extensions/PhotosUpload
tmp=$(mktemp -d)
trap 'rm -rf $tmp' EXIT
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8

echo "1. the extension's rules"
swiftc -parse-as-library $ext/Eligible.swift $ext/eligible-check.swift -o $tmp/check && $tmp/check
echo "2. it compiles for iOS 27 devices, and not below (its APIs are iOS 27 only)"
xcrun -sdk iphoneos swiftc -typecheck -parse-as-library -target arm64-apple-ios27.0 -swift-version 6 $ext/Eligible.swift $ext/PhotosUpload.swift
! xcrun -sdk iphoneos swiftc -typecheck -parse-as-library -target arm64-apple-ios26.1 $ext/Eligible.swift $ext/PhotosUpload.swift 2>/dev/null || exit 1

echo "3. prebuild: no extension without RUSHES_BG_SYNC=1, the extension with it"
rsync -a --exclude /ios --exclude /node_modules --exclude /.expo --exclude /.env $mobile/ $tmp/app/
ln -s $mobile/node_modules $tmp/app/node_modules
cd $tmp/app
prebuild() { CI=1 EXPO_OFFLINE=1 npx expo prebuild -p ios --no-install --clean --template ./node_modules/expo/template.tgz >/dev/null }
pbx=ios/RUSHES.xcodeproj/project.pbxproj
RUSHES_BG_SYNC=0 prebuild
! grep -q PhotosUpload $pbx || exit 1
! grep -q RushesSyncGroup ios/RUSHES/Info.plist || exit 1
! grep -q 1C8F.1 ios/RUSHES/PrivacyInfo.xcprivacy || exit 1
! (RUSHES_BG_SYNC=1 prebuild 2>/dev/null) || exit 1 # no RUSHES_UPLOAD_BASE: refused
RUSHES_BG_SYNC=1 RUSHES_UPLOAD_BASE=https://example.r2.cloudflarestorage.com prebuild
grep -q 'productType = "com.apple.product-type.extensionkit-extension"' $pbx
grep -q 'dstPath = "$(EXTENSIONS_FOLDER_PATH)"' $pbx
grep -q 'PBXTargetDependency' $pbx
[[ $(plutil -extract RushesSyncGroup raw ios/RUSHES/Info.plist) == group.com.konradfischer.rushes ]]
grep -q group.com.konradfischer.rushes ios/RUSHES/RUSHES.entitlements
grep -q 1C8F.1 ios/RUSHES/PrivacyInfo.xcprivacy # the app reads the App Group's defaults too

echo "4. the extension target builds unsigned for devices"
xcodebuild -project ios/RUSHES.xcodeproj -target PhotosUpload -sdk iphoneos -configuration Release CODE_SIGNING_ALLOWED=NO \
  SYMROOT=$tmp/xb OBJROOT=$tmp/xb/obj build -quiet 2>&1 | grep -v appintentsmetadataprocessor || true
appex=$tmp/xb/Release-iphoneos/PhotosUpload.appex
[[ $(plutil -extract EXAppExtensionAttributes.EXExtensionPointIdentifier raw $appex/Info.plist) == com.apple.photos.background-upload ]]
[[ $(plutil -extract BackgroundUploadURLBase raw $appex/Info.plist) == https://example.r2.cloudflarestorage.com ]]
[[ $(plutil -extract NSPrivacyAccessedAPITypes.0.NSPrivacyAccessedAPITypeReasons.0 raw $appex/PrivacyInfo.xcprivacy) == 1C8F.1 ]]
echo "all checks passed"
